import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { JwtPayload } from '../auth/auth.dto';
import { DecodedAuthTokens } from '../decorators';
import { AttributeChange, BulkAttributeService } from './bulk-attribute.service';

@UseGuards(JwtAuthGuard)
@Controller('shoper-bulk-attributes')
export class BulkAttributeController {
  constructor(private readonly service: BulkAttributeService) {}

  @Get('search/:kind')
  search(@Param('kind') kind: string, @Query('q') q: string, @Query('page') page: string, @Query('groups') groups: string, @DecodedAuthTokens() tokens: JwtPayload, @Query('by') by?: string) {
    return this.service.search(kind, q, page, tokens, groups, by);
  }

  @Post('groups')
  groups(@Body('ids') ids: unknown, @DecodedAuthTokens() tokens: JwtPayload) {
    return this.service.commonGroups(ids, tokens);
  }

  @Post(':id/preview')
  preview(@Param('id') id: string, @Body() input: AttributeChange, @DecodedAuthTokens() tokens: JwtPayload) {
    return this.service.preview(id, input, tokens);
  }

  @Post(':id/apply')
  apply(@Param('id') id: string, @Body() input: AttributeChange, @DecodedAuthTokens() tokens: JwtPayload) {
    return this.service.apply(id, input, tokens);
  }
}
