import { ApiloSettingsService } from './apilo-settings.service';
import * as fs from 'fs/promises';

describe('ApiloSettingsService', () => {
    it('does not restore deleted status 201 or re-enable targets after saving an empty selection', async () => {
        const service = new ApiloSettingsService();
        let file = JSON.stringify((service as any).defaults());
        jest.spyOn(fs, 'readFile').mockImplementation(async () => file);
        jest.spyOn(fs, 'writeFile').mockImplementation(async (_, data) => { file = String(data); });
        try {
            const current = await service.getSettings();
            await service.patchSettings({ line2: { targetStatusIds: [], targetNames: {201:null}, targetLimits: {201:null} } } as any, current.revision);
            const {line2} = await service.getSettings();
            expect(line2.targetStatusIds).toEqual([]);
            expect(line2.targetNames[201]).toBeUndefined();
            expect(line2.targetLimits[201]).toBeUndefined();
            expect(line2.targetNames[170]).toBe(current.line2.targetNames[170]);
        } finally { jest.restoreAllMocks(); }
    });
    it('removes retired line 1 statuses from assignment configuration', () => {
        const service = new ApiloSettingsService();
        const defaults = (service as any).defaults();
        const normalized = (service as any).normalize({
            ...defaults,
            line1: {
                ...defaults.line1,
                targetStatusIds: [159, 156, 228, 225],
                targetLimits: { 159: 2, 156: 2, 228: 2, 225: 2 },
                tabRotation: {
                    ...defaults.line1.tabRotation,
                    order: [159, 156, 228, 225],
                    participantIds: [159, 156, 228, 225],
                },
                monthlyComputerAssignment: {
                    ...defaults.line1.monthlyComputerAssignment,
                    targetSchedules: {
                        ...defaults.line1.monthlyComputerAssignment.targetSchedules,
                        225: { mode: 'always' },
                    },
                    weekdayTargets: {
                        ...defaults.line1.monthlyComputerAssignment.weekdayTargets,
                        monday: [159, 156, 228, 225],
                    },
                },
            },
        });

        expect(normalized.line1.targetStatusIds).toEqual([159, 156, 228]);
        expect(normalized.line1.targetLimits[225]).toBeUndefined();
        expect(normalized.line1.tabRotation.order).not.toContain(225);
        expect(normalized.line1.tabRotation.participantIds).not.toContain(225);
        expect(normalized.line1.monthlyComputerAssignment.weekdayTargets.monday).not.toContain(225);
        expect(normalized.line1.monthlyComputerAssignment.targetSchedules[225]).toBeUndefined();
    });
});
