import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The first-run page is the guided setup now; old links and bookmarks land there. */
export default function WelcomePage() {
  redirect("/setup");
}
