import { Injectable } from '@nestjs/common';
import { DataSource, EntitySubscriberInterface, InsertEvent, RemoveEvent, UpdateEvent } from 'typeorm';
import { User } from './user.entity';

// Every request used to look the signed-in user up in the database, and a page that opens with
// six requests did it six times. This keeps the lookup for a few seconds and shares one lookup
// between requests that arrive together. Anything that changes a user drops the entry (below),
// so a suspension or role change still applies at once.
const TTL_MS = 10_000;
const MAX = 2000;
const cache = new Map<string, { at: number; p: Promise<User | null> }>();

export function cachedUser(id: string, load: () => Promise<User | null>): Promise<User | null> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  if (cache.size >= MAX) cache.clear();
  const p = load().catch((e) => { cache.delete(id); throw e; });
  cache.set(id, { at: Date.now(), p });
  return p;
}

export function dropCachedUser(id?: string | null) {
  if (id) cache.delete(id);
  else cache.clear();
}

// repository.save() / remove() go through here; the plain repository.update() calls
// call dropCachedUser() themselves.
@Injectable()
export class UserCacheSubscriber implements EntitySubscriberInterface<User> {
  constructor(dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }
  listenTo() { return User; }
  afterInsert(e: InsertEvent<User>) { dropCachedUser(e.entity?.id); }
  afterUpdate(e: UpdateEvent<User>) { dropCachedUser((e.entity as User | undefined)?.id ?? (e.databaseEntity as User | undefined)?.id); }
  afterRemove(e: RemoveEvent<User>) { dropCachedUser(e.entityId as string ?? e.entity?.id); }
}
