import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-[22px] font-semibold tracking-[-0.025em]">This page does not exist</h1>
      <p className="text-[13px] text-muted">Check the address, or go back to the overview.</p>
      <Button asChild variant="primary">
        <Link href="/">Go to overview</Link>
      </Button>
    </main>
  );
}
