// Mirrors the year-in-review layout: header, then the 9:16 story beside the export card.
export default function WrappedLoading() {
  return (
    <div className="animate-pulse space-y-5 p-4 motion-reduce:animate-none sm:p-6">
      <div className="space-y-2">
        <div className="bg-muted h-7 w-40 rounded-md" />
        <div className="bg-muted/70 h-4 w-72 max-w-full rounded-md" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="bg-muted mx-auto aspect-[9/16] w-full max-w-[22.5rem] rounded-[1.75rem] lg:mx-0 lg:w-[22.5rem]" />
        <div className="bg-muted/70 h-56 rounded-xl lg:max-w-md" />
      </div>
    </div>
  );
}
