import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { validateWithZod } from '../auth/auth.schemas';
import {
  AuthenticatedRequest,
  Roles,
  SessionAuthGuard,
} from '../auth/session-auth.guard';
import {
  searchRecipientSchema,
  sendTransferSchema,
} from './transfers.schemas';
import { TransfersService } from './transfers.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class TransfersController {
  constructor(private readonly transfersService: TransfersService) {}

  @Get('transfers/search-recipient')
  async searchRecipient(
    @Query('publicId') publicId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const validated = validateWithZod(searchRecipientSchema, { publicId });
    return await this.transfersService.searchRecipient(
      validated.publicId,
      req.user!.id,
    );
  }

  @Post('transfers/send')
  @HttpCode(HttpStatus.OK)
  async sendTransfer(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const validated = validateWithZod(sendTransferSchema, body);
    return await this.transfersService.sendTransfer(req.user!.id, validated);
  }

  @Get('transfers/my-history')
  async getMyTransfers(@Req() req: AuthenticatedRequest) {
    return await this.transfersService.getMyTransfers(req.user!.id);
  }

  @Get('notifications')
  async getNotifications(@Req() req: AuthenticatedRequest) {
    return await this.transfersService.getNotifications(req.user!.id);
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  async markAllNotificationsRead(@Req() req: AuthenticatedRequest) {
    return await this.transfersService.markAllNotificationsRead(req.user!.id);
  }

  @Patch('notifications/:id/read')
  async markNotificationRead(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.transfersService.markNotificationRead(req.user!.id, id);
  }

  @Get('admin/transfers')
  @Roles(UserRole.ADMINISTRADOR, UserRole.MODERADOR)
  async getAllTransfersForAdmin(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
  ) {
    return await this.transfersService.getAllTransfersForAdmin({
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
      search,
    });
  }
}
