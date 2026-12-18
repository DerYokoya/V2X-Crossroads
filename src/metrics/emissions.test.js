import { describe, it, expect } from 'vitest';
import { vehicleEmissionsProxy, fleetEmissionsProxy, PROXY_CONSTANTS } from './emissions.js';

describe('fuel and CO2 proxy (M2-05)', () => {
  it('is labeled as a proxy, not a validated model', () => {
    expect(PROXY_CONSTANTS.model).toBe('proxy');
    expect(vehicleEmissionsProxy().model).toBe('proxy');
    expect(fleetEmissionsProxy().model).toBe('proxy');
  });

  it('computes idle fuel by hand: 1 h idle = 0.3 L', () => {
    const r = vehicleEmissionsProxy({ idleTimeSeconds: 3600, stopCount: 0 });
    expect(r.idleFuelLiters).toBeCloseTo(0.3, 9);
    expect(r.stopFuelLiters).toBe(0);
    expect(r.fuelLiters).toBeCloseTo(0.3, 9);
  });

  it('computes stop fuel by hand: 10 stops = 0.3 L', () => {
    const r = vehicleEmissionsProxy({ idleTimeSeconds: 0, stopCount: 10 });
    expect(r.stopFuelLiters).toBeCloseTo(0.3, 9);
    expect(r.fuelLiters).toBeCloseTo(0.3, 9);
  });

  it('converts fuel to CO2 at 2.31 kg/L', () => {
    const r = vehicleEmissionsProxy({ idleTimeSeconds: 3600, stopCount: 10 });
    expect(r.fuelLiters).toBeCloseTo(0.6, 9);
    expect(r.co2Kg).toBeCloseTo(0.6 * 2.31, 9);
  });

  it('handles empty and partial input', () => {
    expect(vehicleEmissionsProxy().fuelLiters).toBe(0);
    const fleet = fleetEmissionsProxy([{ idleTimeSeconds: 1800, stopCount: 4 }]);
    expect(fleet.vehicles).toBe(1);
    expect(fleet.fuelLiters).toBeCloseTo(0.15 + 4 * 0.03, 9);
    expect(fleet.meanFuelLitersPerVehicle).toBeCloseTo(fleet.fuelLiters, 9);
    expect(fleetEmissionsProxy([]).meanFuelLitersPerVehicle).toBe(0);
  });
});
