import { LockKeyhole } from "lucide-react";

import { Button } from "../../components/ui/Button";

type TrialFeaturePromptProps = {
  feature: string;
  onSignIn: () => void;
};

export function TrialFeaturePrompt({ feature, onSignIn }: TrialFeaturePromptProps) {
  return (
    <section className="trial-feature-prompt" aria-label={`${feature} requires an account`}>
      <span className="trial-feature-prompt-icon" aria-hidden="true">
        <LockKeyhole size={18} />
      </span>
      <div className="trial-feature-prompt-copy">
        <strong>Sign in or sign up to use {feature}</strong>
        <p>This feature needs an account and an online connection.</p>
      </div>
      <Button variant="bare" type="button" className="primary" onClick={onSignIn}>
        Sign in or sign up
      </Button>
    </section>
  );
}
