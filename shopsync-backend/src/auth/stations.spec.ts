import { BadRequestException } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { ApiloTokenService } from "./apilo-token.service";

describe("station presence", () => {
  const controller = () => new AuthController({} as AuthService, {} as ApiloTokenService);
  afterEach(() => jest.restoreAllMocks());

  it("renews one station without resetting its start and expires it after three minutes", () => {
    const api = controller();
    const clock = jest.spyOn(Date, "now").mockReturnValue(1000);
    const station = { id: "a".repeat(24), name: "Biuro" };
    api.reportStation(station);
    clock.mockReturnValue(46000);
    api.reportStation({ ...station, name: "Magazyn" });
    expect(api.listStations()).toEqual([{ name: "Magazyn", since: 1000, lastSeen: 46000 }]);
    clock.mockReturnValue(226000);
    expect(api.listStations()).toEqual([]);
  });

  it("rejects incomplete reports", () => {
    expect(() => controller().reportStation({})).toThrow(BadRequestException);
  });
});
