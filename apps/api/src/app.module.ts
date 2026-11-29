import { Injectable, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { TableModule } from './table/table.module';
import { TransfersModule } from './transfers/transfers.module';

@Injectable()
export class SessionAwareThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const sid = req?.cookies?.bolita_sid;
    if (typeof sid === 'string' && sid.length > 0) {
      return `sid:${sid}`;
    }
    return req?.ip || req?.ips?.[0] || 'unknown';
  }
}

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: 240,
      },
    ]),
    PrismaModule,
    AuthModule,
    TableModule,
    AdminModule,
    TransfersModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: SessionAwareThrottlerGuard,
    },
  ],
})
export class AppModule {}
