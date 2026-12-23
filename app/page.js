import ObjectDetection from "@/component/object-detection";

export default function Home() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5">
      <header className="flex h-16 shrink-0 items-center justify-between gap-4">
        <span className="font-semibold">AI Object Detector</span>
        <a
          href="https://github.com/josephvillanueva/ai-object-detector"
          className="py-2 text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Source
        </a>
      </header>

      <main className="flex-1 pb-10 pt-4 sm:pt-8">
        <ObjectDetection />
      </main>

      <footer className="py-6 text-sm text-muted">
        Built by{" "}
        <a
          href="https://joseph-villanueva-portfolio.vercel.app"
          className="text-ink underline underline-offset-4"
        >
          Joseph Villanueva
        </a>
      </footer>
    </div>
  );
}
