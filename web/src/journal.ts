const KEY = "eoa.pilot.v1";
const MARK = /^[a-z0-9]+(?:-[a-z0-9]+)*\/(en|id)$/;
export const activities = ["guess", "draw", "laboratory", "forecast"] as const;
export type Activity = typeof activities[number];
type Score = { value: number; unit: "days" | "views" | "parameter" };
export interface Journal {
  marks: string[];
  guess: number;
  results: Partial<Record<Activity, Score>>;
}

const empty = (): Journal => ({ marks: [], guess: 0, results: {} });
let current = empty();
let available = true;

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
    current = {
      marks: Array.isArray(parsed?.marks) ? [...new Set<string>(parsed.marks.filter((mark: unknown) => typeof mark === "string" && MARK.test(mark)))].slice(0, 1000) : [],
      guess: [1, 3, 7].includes(parsed?.guess) ? parsed.guess : 0,
      results,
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

export function storageAvailable() {
  return available;
}
