import { redirect } from "next/navigation";
import { SecondFactorForm } from "@/components/login-form";
import { pendingSecondFactorUser } from "@/lib/auth";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Two-factor sign-in" };
export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  if (!(await pendingSecondFactorUser())) redirect("/login");
  const { LoginFrame } = await themeSlots();
  return (
    <main>
      <LoginFrame title="Two-factor sign-in">
        <p className="text-[13px] text-muted">Your password was right. Now the code from your authenticator app.</p>
        <SecondFactorForm />
      </LoginFrame>
    </main>
  );
}
