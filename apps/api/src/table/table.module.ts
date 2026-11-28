import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ServerClockService } from '../common/server-clock.service';
import { TableController } from './table.controller';
import { TableService } from './table.service';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [TableController],
  providers: [TableService, ServerClockService],
  exports: [TableService, ServerClockService],
})
export class TableModule {}
