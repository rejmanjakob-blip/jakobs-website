import { liveTabs, type BoardState, type DashboardState } from "@/lib/board-state";

export type DomainProgress = { title: string; percent: number; counted: number };
type Metric = { value: number; boxMode?: boolean | undefined; boxTotal?: number | undefined; boxFilled?: boolean[] | undefined };

/** Completion of one progress/checkbox box as 0–100, or null when a checkbox box has no total. */
export function metricPercent(box: Metric): number | null {
  if (box.boxMode) {
    if (!box.boxTotal) return null;
    const filled = (box.boxFilled ?? []).filter(Boolean).length;
    return Math.min(100, (filled / box.boxTotal) * 100);
  }
  return Math.min(100, Math.max(0, box.value));
}

/** Read-only overview: average completion of every metric box in each parent tab and its subtabs. */
export function domainProgress(board: BoardState): DomainProgress[] {
  return liveTabs(board.dashboards).map(parent => {
    const pages: DashboardState[] = [parent, ...parent.subTabs];
    const percents = pages.flatMap(page => [...page.items, ...page.bars].map(metricPercent)).filter((p): p is number => p !== null);
    const percent = percents.length ? percents.reduce((sum, p) => sum + p, 0) / percents.length : 0;
    return { title: parent.title, percent, counted: percents.length };
  });
}
