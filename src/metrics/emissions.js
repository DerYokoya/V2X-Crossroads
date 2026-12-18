// Fuel and CO2 proxy (M2-05).
//
// IMPORTANT: this is a PROXY, not a validated emissions model. It estimates
// fuel from two coarse inputs — time spent idling and the number of
// stop-and-go events — using fixed per-unit rates. It ignores vehicle type,
// speed profile, grade, and weather. Report it as "proxy" everywhere it is
// shown (see plan section 7 and M7-01 limitations).
//
// Formula:
//   fuel_L  = idleTimeSeconds/3600 * IDLE_FUEL_L_PER_H
//           + stopCount * FUEL_L_PER_STOP
//   co2_kg  = fuel_L * CO2_KG_PER_L_FUEL
//
// Constants are documented guesses for a typical gasoline passenger car;
// they are tunable but must stay labeled as a proxy.

export const PROXY_CONSTANTS = Object.freeze({
  model: 'proxy',
  IDLE_FUEL_L_PER_H: 0.3, // liters per hour at idle
  FUEL_L_PER_STOP: 0.03, // extra liters per stop-and-go cycle (launch enrichment)
  CO2_KG_PER_L_FUEL: 2.31, // kg CO2 per liter of gasoline, tank-to-wheel
});

/**
 * Proxy emissions for one vehicle.
 * @param {object} stats
 * @param {number} [stats.idleTimeSeconds] total seconds the vehicle stood still
 * @param {number} [stats.stopCount] number of stop-and-go events (full stops)
 */
export function vehicleEmissionsProxy({ idleTimeSeconds = 0, stopCount = 0 } = {}) {
  const { IDLE_FUEL_L_PER_H, FUEL_L_PER_STOP, CO2_KG_PER_L_FUEL } = PROXY_CONSTANTS;
  const idleFuelLiters = (idleTimeSeconds / 3600) * IDLE_FUEL_L_PER_H;
  const stopFuelLiters = stopCount * FUEL_L_PER_STOP;
  const fuelLiters = idleFuelLiters + stopFuelLiters;
  return {
    model: 'proxy',
    idleTimeSeconds,
    stopCount,
    idleFuelLiters,
    stopFuelLiters,
    fuelLiters,
    co2Kg: fuelLiters * CO2_KG_PER_L_FUEL,
  };
}

/**
 * Aggregate proxy emissions for a fleet.
 * @param {Array<{idleTimeSeconds?: number, stopCount?: number}>} vehicleStats
 */
export function fleetEmissionsProxy(vehicleStats = []) {
  const perVehicle = vehicleStats.map(vehicleEmissionsProxy);
  const sum = (k) => perVehicle.reduce((acc, v) => acc + v[k], 0);
  return {
    model: 'proxy',
    vehicles: perVehicle.length,
    totalIdleTimeSeconds: sum('idleTimeSeconds'),
    totalStops: sum('stopCount'),
    fuelLiters: sum('fuelLiters'),
    co2Kg: sum('co2Kg'),
    meanFuelLitersPerVehicle: perVehicle.length ? sum('fuelLiters') / perVehicle.length : 0,
    perVehicle,
  };
}
