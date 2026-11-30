import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';

import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  request?: Request;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Never throws. An audit write failing must not take down the operation that
   * succeeded — it gets logged and the request carries on.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: entry.actorId ?? null,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId ?? null,
          summary: entry.summary,
          metadata: entry.metadata ? JSON.stringify(entry.metadata) : null,
          ip: entry.request ? clientIp(entry.request) : null,
          userAgent: entry.request?.get('user-agent')?.slice(0, 255) ?? null,
        },
      });
    } catch (error) {
      this.logger.error(`Failed to write audit entry ${entry.action}`, error as Error);
    }
  }
}

export function clientIp(request: Request): string | null {
  const forwarded = request.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]!.trim().slice(0, 64);
  return request.ip?.slice(0, 64) ?? null;
}
