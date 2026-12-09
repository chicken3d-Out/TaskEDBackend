import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Between, MoreThanOrEqual, Repository } from 'typeorm';
import { CalendarEvent } from './calendar-event.entity';
import { User } from '../users/user.entity';
import { Role, AccountStatus } from '../common/enums/role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { NotificationType } from '../notifications/notification.entity';

export interface UpsertCalendarEventDto {
  title: string;
  description: string;
  eventDate: string; // ISO date string
  zoomLink?: string;
  isAnnouncement?: boolean;
}

// Events are stored in UTC; people read them in Philippine time (UTC+8, no daylight saving).
// Who is told about an event (push + bell). Teachers and the others simply see it on the calendar.
const NOTIFIED_ROLES: Role[] = [Role.ADMIN_OFFICER, Role.SCHOOL_HEAD, Role.NON_TEACHING];

// The meeting link of an event must be a Microsoft Teams link.
const teamsLink = (raw?: string | null): string | null => {
  const text = (raw ?? '').trim();
  if (!text) return null;
  const urls = (text.match(/https?:\/\/[^\s<>"')]+/gi) ?? []).map((x) => x.replace(/[.,;]+$/, ''));
  const v = urls[0] ?? text;
  let u: URL;
  try { u = new URL(v); } catch { throw new BadRequestException('Please paste a Microsoft Teams meeting link.'); }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || !(h === 'teams.microsoft.com' || h === 'teams.cloud.microsoft' || h === 'teams.live.com' || h === 'teams.microsoft.us' || h.endsWith('.teams.microsoft.us'))) {
    throw new BadRequestException('Please paste a Microsoft Teams meeting link (it starts with https://teams.microsoft.com/…).');
  }
  return v.slice(0, 2000);
};

const MANILA_MS = 8 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MIN_MS = 60 * 1000;
// A reminder is still sent if the server was busy/asleep for a few minutes; later than that it is skipped.
const LATE_OK_MS = 10 * MIN_MS;

const manila = (d: Date) => new Date(d.getTime() + MANILA_MS);
// An event saved with 12:00 AM (Philippine time) means "all day" - it has no start time.
const isAllDay = (d: Date) => { const m = manila(d); return m.getUTCHours() === 0 && m.getUTCMinutes() === 0; };
const manilaDay = (d: Date) => manila(d).toISOString().slice(0, 10);
const clock = (d: Date) => {
  const m = manila(d);
  const h = m.getUTCHours(), mi = m.getUTCMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const brief = (t: string) => (t.length > 160 ? t.slice(0, 157).trimEnd() + '…' : t);

@Injectable()
export class CalendarService implements OnModuleInit {
  private readonly log = new Logger(CalendarService.name);
  // Upcoming events kept in memory, so the once-a-minute check never wakes the database.
  private upcoming: CalendarEvent[] = [];

  constructor(
    @InjectRepository(CalendarEvent) private repo: Repository<CalendarEvent>,
    @InjectRepository(User) private usersRepo: Repository<User>,
    private notificationsService: NotificationsService,
    private realtimeGateway: NotificationsGateway,
  ) {}

  onModuleInit() {
    void this.refreshUpcoming();
  }

  private async refreshUpcoming() {
    try {
      const now = Date.now();
      this.upcoming = await this.repo.find({
        where: { eventDate: Between(new Date(now - 24 * HOUR_MS), new Date(now + 4 * 24 * HOUR_MS)) },
      });
    } catch (e) {
      this.log.warn(`Could not load upcoming events: ${(e as Error).message}`);
    }
  }

  // Only the Administrator and every Administrative Officer
  // can create/edit calendar events and announcements.
  private assertCanManage(user: User) {
    if (user.role !== Role.ADMINISTRATOR && user.role !== Role.ADMIN_OFFICER) {
      throw new ForbiddenException(
        'Only Administrators and Administrative Officers can manage the calendar',
      );
    }
  }

  async create(user: User, dto: UpsertCalendarEventDto): Promise<CalendarEvent> {
    this.assertCanManage(user);
    const event = this.repo.create({
      title: dto.title,
      description: dto.description,
      eventDate: new Date(dto.eventDate),
      zoomLink: teamsLink(dto.zoomLink),
      isAnnouncement: dto.isAnnouncement ?? true,
      createdBy: user,
    });
    const saved = await this.repo.save(event);
    this.realtimeGateway.broadcast('calendar:changed', {});
    void this.refreshUpcoming();
    // Tell every approved user (not the author). Runs in the background so
    // publishing never waits on hundreds of notifications.
    void this.usersRepo
      .find({ where: { status: AccountStatus.APPROVED } })
      .then((all) =>
        this.notificationsService.createMany(
          all.filter((u) => u.id !== user.id && !!u.role && NOTIFIED_ROLES.includes(u.role)),
          NotificationType.CALENDAR_REMINDER,
          `${saved.isAnnouncement ? 'New announcement' : 'New event'}: "${saved.title}" on ${saved.eventDate.toDateString()}`,
          saved.id,
          saved.isAnnouncement ? 'New announcement' : 'New event',
        ),
      )
      .catch(() => {});
    // The publisher gets one too, so they can see it went out to everyone.
    void this.notificationsService
      .create(user, NotificationType.CALENDAR_REMINDER, `Published to all users: "${saved.title}" on ${saved.eventDate.toDateString()}`, saved.id, 'Event published')
      .catch(() => {});
    return saved;
  }

  async update(user: User, id: string, dto: Partial<UpsertCalendarEventDto>): Promise<CalendarEvent> {
    this.assertCanManage(user);
    const event = await this.repo.findOne({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');

    if (dto.title !== undefined) event.title = dto.title;
    if (dto.description !== undefined) event.description = dto.description;
    if (dto.eventDate !== undefined) {
      event.eventDate = new Date(dto.eventDate);
      // new date or time: its reminders start over
      event.reminderSent = false;
      event.reminderHourSent = false;
      event.reminderStartSent = false;
    }
    if (dto.zoomLink !== undefined) event.zoomLink = teamsLink(dto.zoomLink);
    if (dto.isAnnouncement !== undefined) event.isAnnouncement = dto.isAnnouncement;

    const saved = await this.repo.save(event);
    this.realtimeGateway.broadcast('calendar:changed', {});
    void this.refreshUpcoming();
    return saved;
  }

  async remove(user: User, id: string): Promise<void> {
    this.assertCanManage(user);
    const event = await this.repo.findOne({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');
    await this.repo.remove(event);
    this.realtimeGateway.broadcast('calendar:changed', {});
    void this.refreshUpcoming();
  }

  // Shared public calendar - every approved user sees everything.
  findAll(): Promise<CalendarEvent[]> {
    return this.repo.find({ order: { eventDate: 'ASC' } });
  }

  findAnnouncements(): Promise<CalendarEvent[]> {
    return this.repo.find({
      where: { isAnnouncement: true, eventDate: MoreThanOrEqual(new Date()) },
      order: { eventDate: 'ASC' },
    });
  }

  // Reload the in-memory list a few times a day (it is also reloaded on every create / edit / delete).
  @Cron('0 0 */6 * * *', { timeZone: 'Asia/Manila' })
  refreshUpcomingCron() {
    return this.refreshUpcoming();
  }

  // Every minute, Philippine time. Only looks at the in-memory list; the database is touched only when a
  // reminder is actually due.
  //   - all-day event (no time):   7:00 AM on the day, title + details
  //   - event with a start time:   1 hour before ("will start in an hour"), and at the start time ("started")
  @Cron('0 * * * * *', { timeZone: 'Asia/Manila' })
  async sendDueReminders() {
    const now = Date.now();
    const due: { event: CalendarEvent; kind: 'day' | 'hour' | 'start'; message: string; title: string }[] = [];

    for (const e of this.upcoming) {
      const start = e.eventDate.getTime();
      if (isAllDay(e.eventDate)) {
        if (e.reminderSent) continue;
        const today = manilaDay(new Date(now));
        const seven = Date.parse(`${today}T07:00:00+08:00`);
        if (manilaDay(e.eventDate) === today && now >= seven && now < seven + 12 * HOUR_MS) {
          due.push({ event: e, kind: 'day', title: 'Event today', message: `Today: "${e.title}". ${brief(e.description)}` });
        }
        continue;
      }
      const at = clock(e.eventDate);
      if (!e.reminderHourSent && now >= start - HOUR_MS && now < start - HOUR_MS + LATE_OK_MS) {
        due.push({ event: e, kind: 'hour', title: 'Starting in an hour', message: `Event "${e.title}" will start in an hour (${at}).` });
      }
      if (!e.reminderStartSent && now >= start && now < start + LATE_OK_MS) {
        due.push({ event: e, kind: 'start', title: 'Event started', message: `Event "${e.title}" started (${at}).` });
      }
    }
    if (due.length === 0) return;

    // mark first (in memory) so an overlapping run cannot send twice
    for (const d of due) {
      if (d.kind === 'day') d.event.reminderSent = true;
      else if (d.kind === 'hour') d.event.reminderHourSent = true;
      else d.event.reminderStartSent = true;
    }
    try {
      const everyone = (await this.usersRepo.find({ where: { status: AccountStatus.APPROVED } })).filter((u) => !!u.role && NOTIFIED_ROLES.includes(u.role));
      for (const d of due) {
        await this.repo.update(d.event.id, {
          reminderSent: d.event.reminderSent,
          reminderHourSent: d.event.reminderHourSent,
          reminderStartSent: d.event.reminderStartSent,
        });
        await this.notificationsService.createMany(everyone, NotificationType.CALENDAR_REMINDER, d.message, d.event.id, d.title);
      }
    } catch (e) {
      this.log.warn(`Reminder run failed: ${(e as Error).message}`);
    }
  }
}
