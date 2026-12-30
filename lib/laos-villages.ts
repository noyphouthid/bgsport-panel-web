import { districtKey, foldLaoName, LAOS_DISTRICTS, type LaosDistrict } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";

// Official villages from github.com/tibeemts/laos_province_district_village (v2.1),
// stored in lib/data/laos-villages.json as one "number|name|lat|lon" line per
// village under its district code. Load that file with a dynamic import: it is large.
export type LaosVillage = { code: string; name: string; districtCode: string; lat: number | null; lon: number | null };
export type GeoPoint = { lat: number | null; lon: number | null };

export function parseLaosVillages(data: Record<string, string>): Map<string, LaosVillage[]> {
  return new Map(Object.entries(data).map(([districtCode, lines]) => [
    districtCode,
    lines.split("\n").map((line) => {
      const [number, name, lat, lon] = line.split("|");
      return { code: districtCode + number, name, districtCode, lat: lat ? Number(lat) : null, lon: lon ? Number(lon) : null };
    }),
  ]));
}

export function distanceKm(a: GeoPoint, b: GeoPoint) {
  if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return null;
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const withoutPrefix = (value: string) => value.normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/^\s*(?:ບ້ານ|ບາ້ນ|ບ\s*[.\s])\s*/, "");
export const villageKey = (value: string) => foldLaoName(withoutPrefix(value));
const exactKey = (value: string) => withoutPrefix(value).normalize("NFKC").replace(/\([^)]*\)?/g, "").replace(/[\s._-]/g, "").replace(/ຫຼ/g, "ຫລ");

function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) current.push(Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    previous = current;
  }
  return previous[b.length];
}

/** Farthest a carrier's own GPS point may be from a village with a similar, not equal, name. */
const SIMILAR_NAME_KM = 3;

/**
 * Finds the official village of a carrier branch inside one district. Equal
 * names match directly; a similar name counts only when GPS confirms it, because
 * one letter often separates two real villages (ນາໄພ / ນາໄຊ).
 */
export function matchLaosVillage(villages: readonly LaosVillage[], name: string, point: GeoPoint = { lat: null, lon: null }): LaosVillage | null {
  const nearest = (rows: readonly LaosVillage[]) => {
    const ranked = rows.map((village) => ({ village, km: distanceKm(point, village) })).filter((row): row is { village: LaosVillage; km: number } => row.km !== null).sort((a, b) => a.km - b.km);
    return ranked[0] ?? null;
  };
  // "ດົງໂດກ2" is a second branch in ດົງໂດກ, unless the village itself is numbered.
  for (const text of new Set([name, name.replace(/[\s0-9]+$/, "")])) {
    for (const key of [exactKey, villageKey]) {
      const wanted = key(text);
      if (!wanted) continue;
      const same = villages.filter((village) => key(village.name) === wanted);
      if (same.length === 1) return same[0];
      if (same.length > 1) return nearest(same)?.village ?? null;
    }
  }
  const wanted = villageKey(name.replace(/[\s0-9]+$/, ""));
  if (wanted.length < 4) return null;
  const max = wanted.length < 8 ? 1 : 2;
  const similar = nearest(villages.filter((village) => editDistance(wanted, villageKey(village.name), max) <= max));
  return similar && similar.km <= SIMILAR_NAME_KM ? similar.village : null;
}

/** Carrier GPS points farther than this from every village of the district are wrong. */
const PLAUSIBLE_GPS_KM = 40;

/** The branch position to measure from: its village, else a believable GPS point. */
export function branchPoint(villages: readonly LaosVillage[], matched: LaosVillage | null, point: GeoPoint): GeoPoint {
  if (matched && matched.lat !== null) return { lat: matched.lat, lon: matched.lon };
  const believable = villages.some((village) => { const km = distanceKm(point, village); return km !== null && km <= PLAUSIBLE_GPS_KM; });
  return believable ? point : { lat: null, lon: null };
}

export type LocatedBranch = GeoPoint & { districtCode: string | null; villageCode: string | null };
export type RankedBranch<T> = { branch: T; inVillage: boolean; sameDistrict: boolean; km: number | null };

/** Same village first, then nearest, then the rest of the district, then everything else. */
export function rankBranches<T extends LocatedBranch>(branches: readonly T[], districtCode: string | null, village: LaosVillage | null): RankedBranch<T>[] {
  const group = (row: RankedBranch<T>) => (row.inVillage ? 0 : row.km !== null ? 1 : row.sameDistrict ? 2 : 3);
  return branches
    .map((branch) => ({
      branch,
      inVillage: !!village && branch.villageCode === village.code,
      sameDistrict: !!districtCode && branch.districtCode === districtCode,
      km: village ? distanceKm(village, branch) : null,
    }))
    .sort((a, b) => group(a) - group(b) || (a.km ?? 0) - (b.km ?? 0) || Number(b.sameDistrict) - Number(a.sameDistrict));
}

export type VillageSearchEntry = { village: LaosVillage; key: string; place: string };

/** `describe` returns the district and province names of a district code. */
export function buildVillageSearch(villages: ReadonlyMap<string, LaosVillage[]>, describe: (districtCode: string) => string): VillageSearchEntry[] {
  return [...villages].flatMap(([districtCode, rows]) => {
    const place = foldLaoName(describe(districtCode));
    return rows.map((village) => ({ village, key: villageKey(village.name), place }));
  });
}

const searchWords = (query: string) => withoutPrefix(query).split(/\s+/).map(foldLaoName).filter(Boolean);
// districtKey drops "ເມືອງ", so "ເມືອງໄຊທານີ" and "ເມືອງ ໄຊທານີ" both match.
const inPlace = (place: string, word: string) => place.includes(word) || place.includes(districtKey(word));

/** "ດົງໂດກ", "ດົງໂດກ ໄຊທານີ" or "ໄຊທານີ ດົງໂດກ": one word is the village, the others may name its district or province. */
export function searchVillages(entries: readonly VillageSearchEntry[], query: string, limit = 20): LaosVillage[] {
  const words = searchWords(query);
  return entries
    .flatMap((entry) => {
      const { key, place } = entry;
      const ranks = words
        .filter((word, index) => key.includes(word) && words.every((other, at) => at === index || key.includes(other) || inPlace(place, other)))
        .map((word) => (key === word ? 0 : key.startsWith(word) ? 1 : 2));
      return ranks.length ? [{ entry, rank: Math.min(...ranks) }] : [];
    })
    .sort((a, b) => a.rank - b.rank || a.entry.key.length - b.entry.key.length)
    .slice(0, limit)
    .map(({ entry }) => entry.village);
}

/** Districts by name, optionally with their province: "ໄຊທານີ" or "ວຽງຄຳ ວຽງຈັນ". */
export function searchDistricts(query: string, limit = 5): LaosDistrict[] {
  const words = searchWords(query).map(districtKey).filter(Boolean);
  if (!words.length) return [];
  return LAOS_DISTRICTS
    .flatMap((district) => {
      const names = [district.name, ...(district.aliases ?? [])].map(districtKey);
      const province = foldLaoName(LAOS_PROVINCES.find((item) => item.id === district.provinceId)?.name ?? "");
      const named = words.filter((word) => names.some((name) => name.includes(word)));
      if (!named.length || !words.every((word) => named.includes(word) || province.includes(word))) return [];
      return [{ district, rank: named.some((word) => names.includes(word)) ? 0 : named.some((word) => names.some((name) => name.startsWith(word))) ? 1 : 2 }];
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ district }) => district);
}
