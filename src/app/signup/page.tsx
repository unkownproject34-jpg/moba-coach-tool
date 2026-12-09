import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForms";
import { parseSignupMode } from "@/core/auth/signup";

export default function SignupPage() {
  return (
    <Suspense>
      <AuthForm mode="signup" inviteRequired={parseSignupMode(process.env.SIGNUP_MODE) === "invite"} />
    </Suspense>
  );
}
