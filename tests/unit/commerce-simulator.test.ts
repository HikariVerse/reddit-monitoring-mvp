import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SIMULATOR_PRESETS,
  buildSimulatorMarkdown,
  computeOptimizationImpact,
  computeUnitEconomics,
} from "../../apps/web/src/lib/commerceSimulator.js";
import { compareOrders } from "../../packages/contracts/src/order-check";

describe("cross-border commerce unit economics & return-reduction simulator", () => {
  it("computes unit margins, break-even ACOS, and monthly profit accurately", () => {
    const preset = SIMULATOR_PRESETS[0];
    const res = computeUnitEconomics(preset.input);

    // Price $129: landed = 26 + 4.5 = 30.5, commission = 19.35, FBA = 6.8
    // gross = 129 - 30.5 - 19.35 - 6.8 = 72.35
    // ad = 129 * 0.22 = 28.38, return = 0.085 * 24 = 2.04
    // net = 72.35 - 28.38 - 2.04 = 41.93
    assert.ok(Math.abs(res.landedCostUsd - 30.5) < 1e-6);
    assert.ok(Math.abs(res.referralFeeUsd - 19.35) < 1e-6);
    assert.ok(Math.abs(res.grossProfitPerUnitUsd - 72.35) < 1e-6);
    assert.ok(Math.abs(res.netProfitPerUnitUsd - 41.93) < 1e-6);
    assert.ok(res.breakEvenAcosPct > preset.input.acosPct);
    assert.ok(Math.abs(res.monthlyRevenueUsd - 129 * 600) < 1e-6);
    assert.ok(Math.abs(res.monthlyNetProfitCny - res.monthlyNetProfitUsd * 7.2) < 1e-4);
  });

  it("quantifies VOC return-reduction savings, conversion lift, and payback period", () => {
    const preset = SIMULATOR_PRESETS[0];
    const impact = computeOptimizationImpact(preset.input, preset.optimization);

    assert.equal(impact.newReturnRatePct, 6);
    assert.equal(impact.newMonthlyUnits, 660);
    // 2.5pp reduction * $24 loss * 600 units = $360/mo direct return savings
    assert.ok(Math.abs(impact.monthlyReturnSavingsUsd - 360) < 1e-6);
    assert.ok(impact.monthlyTotalUpliftUsd > impact.monthlyReturnSavingsUsd);
    assert.ok(impact.paybackMonths !== null && impact.paybackMonths > 0 && impact.paybackMonths < 2);

    const md = buildSimulatorMarkdown(preset.input, preset.optimization, impact);
    assert.match(md, /SIFTLINE 跨境单品经营模拟测算单/);
    assert.match(md, /盈亏平衡 ACOS 上限/);
  });

  it("ensures every preset sample CSV is valid under the strict order-check contract", () => {
    for (const preset of SIMULATOR_PRESETS) {
      const checked = compareOrders(preset.sampleCsv);
      assert.ok(checked.change < 0, `expected preset ${preset.id} total return rate to decline`);
      assert.ok(checked.delta < 0, `expected preset ${preset.id} target cause return share to decline`);
      assert.ok(checked.b.loss < checked.a.loss, `expected preset ${preset.id} target cause return loss to drop`);
    }
  });
});
