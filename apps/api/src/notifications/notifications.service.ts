import { Injectable, NotFoundException } from '@nestjs/common';
import type { NotificationFeed, NotificationSummary } from '@pm-desk/types';
import { isNotificationKind } from '@pm-desk/types';

import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';

/** Enough to scroll through; older than this and the sweep has cleared it anyway. */
const FEED_LIMIT = 50;

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Always and only the caller's own notices. There is no route to anybody
   * else's: a notification is addressed to one person, and whether they have
   * read it is theirs.
   */
  async feed(actor: RequestUser, unreadOnly = false): Promise<NotificationFeed> {
    const [rows, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId: actor.id, ...(unreadOnly ? { readAt: null } : {}) },
        orderBy: [{ readAt: 'asc' }, { createdAt: 'desc' }],
        take: FEED_LIMIT,
      }),
      this.prisma.notification.count({ where: { userId: actor.id, readAt: null } }),
    ]);

    return { items: rows.map(toNotification), unread };
  }

  async markRead(id: string, actor: RequestUser): Promise<NotificationSummary> {
    const existing = await this.prisma.notification.findFirst({
      where: { id, userId: actor.id },
      select: { id: true, readAt: true },
    });
    // Same answer as a missing one, so nobody can probe for other people's.
    if (!existing) throw new NotFoundException('That notification does not exist.');

    const updated = await this.prisma.notification.update({
      where: { id },
      // Already read stays read: re-reading does not move the timestamp.
      data: { readAt: existing.readAt ?? new Date() },
    });

    return toNotification(updated);
  }

  async markAllRead(actor: RequestUser): Promise<{ read: number }> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId: actor.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { read: count };
  }
}

type NotificationRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  readAt: Date | null;
  createdAt: Date;
};

function toNotification(row: NotificationRow): NotificationSummary {
  return {
    id: row.id,
    // Written by the sweep from a fixed list, but validated on the way out
    // rather than trusted — the same rule the rest of the app follows for
    // statuses held as strings.
    kind: isNotificationKind(row.kind) ? row.kind : 'MILESTONE_OVERDUE',
    title: row.title,
    body: row.body,
    href: row.href,
    isRead: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}
