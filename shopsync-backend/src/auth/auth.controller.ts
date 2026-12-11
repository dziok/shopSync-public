import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthService } from "./auth.service";
import { ConnectApiloDto, JwtPayload, LoginShoperDto } from "./auth.dto";
import { ApiloTokenService } from "./apilo-token.service";
import { JwtAuthGuard } from "./auth.guard";

@Controller("auth")
export class AuthController {
  private readonly stations = new Map<string, { name: string; since: number; lastSeen: number }>();

  private pruneStations(now: number) {
    for (const [id, station] of this.stations) {
      if (now - station.lastSeen >= 180000) this.stations.delete(id);
    }
  }

  @UseGuards(JwtAuthGuard)
  @Post("stations")
  reportStation(@Body() body: { id?: string; name?: string }) {
    if (typeof body?.id !== "string" || !/^[0-9a-f]{24}$/i.test(body.id) ||
        typeof body.name !== "string" || !body.name.trim() || body.name.length > 60) throw new BadRequestException();
    const now = Date.now();
    this.pruneStations(now);
    this.stations.set(body.id, { name: body.name.trim(), since: this.stations.get(body.id)?.since ?? now, lastSeen: now });
  }

  @UseGuards(JwtAuthGuard)
  @Get("stations")
  listStations() {
    this.pruneStations(Date.now());
    return [...this.stations.values()].sort((a,b) => a.name.localeCompare(b.name, "pl"));
  }
  constructor(
    private readonly authService: AuthService,
    private readonly apiloTokenService: ApiloTokenService,
  ) {}

  @Post("login/shoper")
  loginShoper(@Body() dto: LoginShoperDto) {
    return this.authService.loginShoperAndApilo(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get("apilo-token/status")
  getApiloTokenStatus() {
    return this.apiloTokenService.getStatus();
  }

  @UseGuards(JwtAuthGuard)
  @Post("apilo-token/connect")
  async connectApilo(@Body() dto: ConnectApiloDto, @Req() request: { user: JwtPayload }) {
    await this.apiloTokenService.connect(dto);
    return this.authService.createSession(request.user.shoperToken);
  }

  @UseGuards(JwtAuthGuard)
  @Post("apilo-token/refresh")
  async refreshApilo(@Req() request: { user: JwtPayload }) {
    await this.apiloTokenService.refreshAccessToken();
    return this.authService.createSession(request.user.shoperToken);
  }

  @Get("device-code")
  async getDeviceCode() {
    return this.authService.getDeviceCode();
  }

  @Get("poll-token")
  async pollAccessToken(@Query("device_code") deviceCode: string) {
    return this.authService.pollAccessToken(deviceCode);
  }

  @Get("device-code-prod")
  async getDeviceCodeProd() {
    return this.authService.getDeviceCodeProd();
  }

  @Get("poll-token-prod")
  async pollAccessToken_prod(
    @Query("device_code") deviceCodeProd: string,
    @Query("label") label = "",
  ) {
    return this.authService.pollAccessTokenProd(deviceCodeProd, label);
  }

  @UseGuards(JwtAuthGuard)
  @Get("allegro-token-prod")
  async getSavedAllegroAccessToken(@Query("accountId") accountId = "") {
    return {
      access_token: await this.authService.getAllegroProdAccessToken(accountId || undefined),
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get("allegro-accounts-prod")
  async getAllegroAccounts() {
    return this.authService.getAllegroProdAccounts();
  }

  @UseGuards(JwtAuthGuard)
  @Patch("allegro-accounts-prod/:accountId")
  async renameAllegroAccount(
    @Param("accountId") accountId: string,
    @Body("label") label: string,
  ) {
    return this.authService.renameAllegroProdAccount(accountId, label);
  }

  @UseGuards(JwtAuthGuard)
  @Patch("allegro-accounts-prod/:accountId/default")
  async setDefaultAllegroAccount(@Param("accountId") accountId: string) {
    return this.authService.setDefaultAllegroProdAccount(accountId);
  }

  @UseGuards(JwtAuthGuard)
  @Delete("allegro-accounts-prod/:accountId")
  async deleteAllegroAccount(@Param("accountId") accountId: string) {
    return this.authService.deleteAllegroProdAccount(accountId);
  }
}
