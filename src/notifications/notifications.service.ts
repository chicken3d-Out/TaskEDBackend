import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification, NotificationType } from './notification.entity';
import { User } from '../users/user.entity';
import { NotificationsGateway } from './notifications.gateway';
import { PushService } from '../push/push.service';

// Human-readable titles for the device push banner - the in-app
// notification just uses `message` directly, but a push notification
// needs a short title + body split.
const PUSH_TITLES: Record<NotificationType, string> = {
  [NotificationType.TICKET_UPDATE]: 'Task update',
  [NotificationType.ATTACHMENT_REQUEST]: 'Attachment requested',
  [NotificationType.TICKET_STATUS_CHANGE]: 'Task status changed',
  [NotificationType.ACCOUNT_APPROVED]: 'Account approved',
  [NotificationType.ACCOUNT_REJECTED]: 'Account update',
  [NotificationType.CALENDAR_REMINDER]: 'Upcoming event',
  [NotificationType.FORUM_REVIEW]: 'Forum',
  [NotificationType.TRAVEL_AUTHORITY]: 'Travel Authority',
  [NotificationType.SERVICE_CREDIT]: 'Service Credits',
};

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification) private repo: Repository<Notification>,
    private gateway: NotificationsGateway,
    private pushService: PushService,
  ) {}

  async create(
    user: User,
    type: NotificationType,
    message: string,
    relatedEntityId?: string,
    title?: string,
  ): Promise<Notification> {
    const notification = this.repo.create({
      user,
      type,
      message,
      relatedEntityId: relatedEntityId ?? null,
    });
    const saved = await this.repo.save(notification);
    this.gateway.pushToUser(user.id, saved);

    // Fire-and-forget: device push is a nice-to-have on top of the
    // in-app/realtime notification above, never something that should
    // block or fail the request that triggered it.
    this.pushService
      .sendToUser(user, title ?? PUSH_TITLES[type] ?? 'TaskEd', message, {
        type,
        relatedEntityId: relatedEntityId ?? '',
      })
      .catch(() => {});

    return saved;
  }

  // Used by the "Test notifications" button: sends one real notification to the person and
  // says what happened, so a missing banner can be traced to its cause.
  async testPush(user: User) {
    const saved = await this.repo.save(
      this.repo.create({ user, type: NotificationType.TICKET_UPDATE, message: 'This is a test notification from TaskEd.', relatedEntityId: null }),
    );
    this.gateway.pushToUser(user.id, saved);
    const r = await this.pushService.sendToUser(user, 'TaskEd test', 'If you see this banner, push notifications work.', {
      type: NotificationType.TICKET_UPDATE,
      relatedEntityId: '',
    });
    return { firebase: this.pushService.enabled, hasToken: !!user.pushToken, sent: r.sent, reason: r.reason ?? null };
  }

  // Same message to many people; one failure never stops the rest.
  async createMany(users: User[], type: NotificationType, message: string, relatedEntityId?: string, title?: string) {
    for (const u of users) {
      try { await this.create(u, type, message, relatedEntityId, title); } catch { /* best effort */ }
    }
  }

  findForUser(userId: string): Promise<Notification[]> {
    return this.repo.find({
      where: { user: { id: userId } },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async markRead(userId: string, id: string): Promise<Notification | null> {
    const notification = await this.repo.findOne({
      where: { id, user: { id: userId } },
    });
    if (!notification) return null;
    notification.read = true;
    return this.repo.save(notification);
  }
}
