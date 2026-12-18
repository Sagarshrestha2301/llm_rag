import type { ButtonProps } from "../ui/button";
import { Button } from "../ui/button";

/**
 * Semantic alias over Button: the shared pressable control with the 120ms scale-down
 * feedback already built into the button base styles. New UI uses this name.
 */
export function PressableButton(props: ButtonProps) {
  return <Button {...props} />;
}
