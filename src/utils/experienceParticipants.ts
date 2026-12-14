export interface ExperienceAgeBand {
  key: "younger" | "older";
  minAge: number;
  maxAge: number;
}

export interface ExperienceParticipantRecord {
  key?: string;
  name?: string;
  label?: string;
  ageRange?: string;
  count?: number;
}

export const DEFAULT_EXPERIENCE_AGE_BANDS: ExperienceAgeBand[] = [
  { key: "younger", minAge: 9, maxAge: 12 },
  { key: "older", minAge: 13, maxAge: 17 },
];

const savedAge = (value: unknown, fallback: number): number => {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** Keep numeric editor mistakes visible to validation instead of silently changing the public rules. */
export const normalizeExperienceAgeBands = (raw: unknown): ExperienceAgeBand[] => {
  const rows = Array.isArray(raw) ? raw : [];
  return DEFAULT_EXPERIENCE_AGE_BANDS.map((fallback) => {
    const saved = rows.find((row) => row && typeof row === "object" && (row as { key?: unknown }).key === fallback.key) as Partial<ExperienceAgeBand> | undefined;
    return {
      key: fallback.key,
      minAge: savedAge(saved?.minAge, fallback.minAge),
      maxAge: savedAge(saved?.maxAge, fallback.maxAge),
    };
  });
};

export const experienceAgeBandErrors = (bands: ExperienceAgeBand[]): string[] => {
  const errors: string[] = [];
  bands.forEach((band, index) => {
    if (!Number.isInteger(band.minAge) || !Number.isInteger(band.maxAge) || band.minAge < 0 || band.maxAge < 0) {
      errors.push(`Age band ${index + 1} must use whole, non-negative ages.`);
    } else if (band.minAge > band.maxAge) {
      errors.push(`Age band ${index + 1} must start at or before its ending age.`);
    }
  });
  if (bands.length === 2 && bands.every((band) => Number.isInteger(band.minAge) && Number.isInteger(band.maxAge)) && bands[1].minAge !== bands[0].maxAge + 1) {
    errors.push("The second age band must start immediately after the first, with no gap or overlap.");
  }
  return errors;
};

export const experienceAgeRange = (band: ExperienceAgeBand): string => `${band.minAge}–${band.maxAge}`;

const countValue = (value: unknown): number => {
  const parsed = typeof value === "string" && value.trim() === "" ? 0 : Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
};

export const experienceParticipantRecords = (
  counts: Record<string, unknown>,
  bands: ExperienceAgeBand[],
): ExperienceParticipantRecord[] => bands
  .map((band) => ({ key: band.key, ageRange: experienceAgeRange(band), count: countValue(counts[band.key]) }))
  .filter((row) => (row.count || 0) > 0);

/** New rows carry a count; old rows each represent one named participant. */
export const experienceParticipantTotal = (participants: unknown): number => {
  if (!Array.isArray(participants)) return 0;
  return participants.reduce((total, row) => {
    if (!row || typeof row !== "object") return total;
    const record = row as ExperienceParticipantRecord;
    return total + (Object.prototype.hasOwnProperty.call(record, "count") ? countValue(record.count) : 1);
  }, 0);
};

export const experienceParticipantBreakdown = (participants: unknown): string => {
  if (!Array.isArray(participants)) return "Not provided";
  const groups = new Map<string, number>();
  participants.forEach((row) => {
    if (!row || typeof row !== "object") return;
    const record = row as ExperienceParticipantRecord;
    const range = typeof record.ageRange === "string" && record.ageRange.trim() ? record.ageRange.trim() : "age not recorded";
    const count = Object.prototype.hasOwnProperty.call(record, "count") ? countValue(record.count) : 1;
    groups.set(range, (groups.get(range) || 0) + count);
  });
  const summary = [...groups.entries()].filter(([, count]) => count > 0).map(([range, count]) => `${count} aged ${range}`);
  return summary.length ? summary.join(", ") : "Not provided";
};
