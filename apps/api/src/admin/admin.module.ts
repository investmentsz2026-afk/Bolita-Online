import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TableModule } from '../table/table.module';
import { AdminController } from './admin.controller';
import { CashierService } from './cashier.service';

@Module({
  imports: [AuthModule, TableModule],
  controllers: [AdminController],
  providers: [CashierService],
  exports: [CashierService],
})
export class AdminModule {}
