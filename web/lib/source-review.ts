import data from "../public/data/source-review.json";

type SourceReview = {
  date: string;
  outcome: "no-new-publications" | "incorporated" | "pending-editorial";
  scope: { from: string; through: string; description: string };
  sources: { title: string; url: string }[];
};

export const latestSourceReview = data.latestComplete as SourceReview | null;

export function formatReviewDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}

export const sourceReviewMessages: Record<SourceReview["outcome"], string> = {
  "no-new-publications": "Keine neuen relevanten Veröffentlichungen gefunden.",
  incorporated: "Neue Veröffentlichungen wurden eingearbeitet.",
  "pending-editorial": "Neue Veröffentlichungen werden redaktionell geprüft.",
};
