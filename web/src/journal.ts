const KEY = "eoa.pilot.v1";
const MARK = /^[a-z0-9]+(?:-[a-z0-9]+)*\/(en|id)$/;
const EVENT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const activities = ["guess", "draw", "laboratory", "forecast"] as const;
export type Activity = typeof activities[number];
type Score = { value: number; unit: "days" | "views" | "parameter" };
export type ComparePreset = {
  id: string;
  name: string;
  cases: [string, string?, string?];
  edition: "en" | "id";
  window: "short" | "all";
  mode: "raw" | "excess";
};
export interface Journal {
  marks: string[];
  guess: number;
  results: Partial<Record<Activity, Score>>;
  comparePresets: ComparePreset[];
}

const empty = (): Journal => ({ marks: [], guess: 0, results: {}, comparePresets: [] });
let current = empty();
let available = true;

function parsePreset(value: unknown): ComparePreset | null {
  const record = value as Partial<ComparePreset> | null;
  if (!record || typeof record !== "object") return null;
  if (typeof record.id !== "string" || !record.id) return null;
  if (typeof record.name !== "string" || !record.name.trim()) return null;
  if (record.edition !== "en" && record.edition !== "id") return null;
  if (record.window !== "short" && record.window !== "all") return null;
  if (record.mode !== "raw" && record.mode !== "excess") return null;
  if (!Array.isArray(record.cases)) return null;
  const unique = [...new Set(record.cases.filter((item): item is string => typeof item === "string" && EVENT_ID.test(item)).slice(0, 3))];
  if (!unique.length) return null;
  return {
    id: record.id,
    name: record.name.trim().slice(0, 64),
    cases: [unique[0], unique[1], unique[2]],
    edition: record.edition,
    window: record.window,
    mode: record.mode,
  };
}

export function readJournal(): Journal {
  if (!available) return current;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === null) return available ? empty() : current;
    const parsed = JSON.parse(stored);
    const results: Journal["results"] = {};
    for (const item of activities) {
      const score = parsed?.results?.[item];
      if (Number.isFinite(score?.value) && ["days", "views", "parameter"].includes(score?.unit)) {
        results[item] = { value: score.value, unit: score.unit };
      }
    }
    const parsedPresets: ComparePreset[] = Array.isArray(parsed?.comparePresets)
      ? (parsed.comparePresets as unknown[])
        .map((item: unknown) => parsePreset(item))
        .filter((item: ComparePreset | null): item is ComparePreset => item !== null)
      : [];
    current = {
      marks: Array.isArray(parsed?.marks) ? [...new Set<string>(parsed.marks.filter((mark: unknown) => typeof mark === "string" && MARK.test(mark)))].slice(0, 1000) : [],
      guess: [1, 3, 7].includes(parsed?.guess) ? parsed.guess : 0,
      results,
      comparePresets: [...new Map<string, ComparePreset>(parsedPresets.map((item) => [item.id, item])).values()].slice(0, 30),
    };
    available = true;
  } catch (error) {
    if (error instanceof SyntaxError) { current = empty(); available = true; }
    else available = false;
  }
  return current;
}

export function storeJournal(value: Journal) {
  current = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
    available = true;
  } catch {
    available = false;
  }
}

export function clearJournal() {
  current = empty();
  try {
    localStorage.removeItem(KEY);
    available = true;
  } catch {
    available = false;
  }
}

export function toggleMark(mark: string) {
  if (!MARK.test(mark)) return;
  const value = readJournal();
  value.marks = value.marks.includes(mark) ? value.marks.filter(entry => entry !== mark) : [...value.marks, mark];
  storeJournal(value);
}

export function saveExperiment(activity: Activity, score: Score) {
  if (!Number.isFinite(score.value)) return;
  const value = readJournal();
  value.results[activity] = score;
  storeJournal(value);
}

export function saveComparePreset(preset: Omit<ComparePreset, "id">) {
  const value = readJournal();
  const id = typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const safe = parsePreset({ ...preset, id });
  if (!safe) return null;
  value.comparePresets = [safe, ...value.comparePresets.filter(item => item.name !== safe.name)].slice(0, 30);
  storeJournal(value);
  return safe;
}

export function removeComparePreset(id: string) {
  const value = readJournal();
  value.comparePresets = value.comparePresets.filter(item => item.id !== id);
  storeJournal(value);
}

export function storageAvailable() {
  return available;
}
