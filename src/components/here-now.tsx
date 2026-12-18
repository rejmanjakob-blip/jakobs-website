import { useHereNow } from "@/hooks/use-here-now";

/** Top bar count of open boards. Its own component, so a new count never re-renders the board. */
export function HereNow() {
  const here = useHereNow();
  if (here === null) return null;
  return <span data-here-now className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px]" title="Tabs and devices with the board open right now, including this one">
    <span aria-hidden="true" className="size-1.5 rounded-full bg-foreground" />{here}<span className="sr-only sm:not-sr-only">here now</span>
  </span>;
}
