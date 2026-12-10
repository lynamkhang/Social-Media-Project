import { SignupForm } from "@/components/auth/signup-form";

const SignupPage = () => {
  return (
    <main className="bg-gradient-auth flex min-h-dvh w-full flex-col items-center justify-center px-4 py-8 sm:px-6 md:p-10">
      <div className="w-full max-w-md md:max-w-4xl">
        <SignupForm />
      </div>
    </main>
  );
};

export default SignupPage;
