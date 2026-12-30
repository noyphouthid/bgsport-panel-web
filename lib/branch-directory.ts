import { foldLaoName } from "@/lib/laos-districts";
import type { TransportBranch } from "@/lib/transport-branches";

export type DirectoryRow = { carrier: string; branch: TransportBranch };

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
/** "Anousith Express" → "Anousith", as staff write it to customers. */
export const carrierShortName = (name: string) => name.replace(/ (?:Express|Logistic)$/, "");

/** The message sent to customers. A detail the branch does not have is left out. */
export function branchCopyText({ carrier, branch }: DirectoryRow) {
  const details = [
    ["ຝາກສາຂາ", branch.name],
    ["ລະຫັດສາຂາ", branch.code],
    ["ເມືອງ", branch.district],
    ["ແຂວງ", branch.province],
  ].map(([label, value]) => [label, oneLine(value)]);
  return [`ຂົນສົ່ງ ${carrierShortName(carrier)}`, ...details.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`)].join("\n");
}

// foldLaoName drops text in brackets, but branch names keep the district there.
const fold = (value: string) => foldLaoName(value.replace(/[()]/g, " "));

export function branchSearchKey({ carrier, branch }: DirectoryRow) {
  return [branch.name, branch.code, branch.village ?? "", branch.district, branch.province, carrier].map(fold).join("|");
}

/** Every word must appear somewhere, so "ພູວົງ anousith" narrows by place and carrier. */
export function matchesBranchSearch(key: string, query: string) {
  return query.split(/\s+/).map(fold).every((word) => key.includes(word));
}
