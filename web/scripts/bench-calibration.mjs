/**
 * What a pass at production's size says about the local heap cap (#2085). `local` is that pass's row, and `pass(cap)`
 * runs the same size under another cap. Only `crashed` is a memory result: a pass that ended `failed` (a refused write,
 * a wrong answer) would fail under any cap, so it has no offset. Caps go up in steps of 16 MiB, so an offset is an upper bound.
 */
export async function calibrate(local, cap, pass) {
  const size = `calibration: ${local.retainedMiB} MiB`;
  const notMemory = (at) => `${size} failed at ${at}, and not from memory: see the row's result. No offset to record`;
  if (local.result === "ok") return `${size} passes ${cap ? `at the ${cap} MiB cap` : "without a cap"}: no offset to record`;
  if (local.result !== "crashed") return notMemory(cap ? `${cap} MiB` : "no cap");
  if (!cap) return `${size} crashed without a cap: no offset to record`;
  let last = cap;
  for (let next = cap + 16; next <= Math.max(320, cap + 16); next += 16) {
    const { result } = await pass(next);
    if (result === "ok") return `${size} runs out of memory at ${last} MiB and passes at ${next} MiB. If production runs this size, record an offset of at most ${next - cap} MiB`;
    if (result !== "crashed") return notMemory(`${next} MiB`);
    last = next;
  }
  return `${size} runs out of memory at every cap up to ${last} MiB. If production runs this size, record an offset of more than ${last - cap} MiB`;
}
