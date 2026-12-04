import { useGT } from "gt-react";
import type { Ref } from "react";

import { InputGroup, InputGroupInput } from "~/components/ui/input-group";

export function FileSearchField({
  ref,
  ...props
}: {
  ariaLabel: string;
  name: string;
  placeholder?: string;
  onClose: () => void;
  onValueChange: (value: string) => void;
  ref: Ref<HTMLInputElement>;
  value: string;
}) {
  const gt = useGT();
  return (
    <InputGroup variant="ghost" className="h-7 min-w-0 flex-1">
      {/* Native search inputs clear on Escape even during IME composition. */}
      <InputGroupInput
        dir="ltr"
        ref={ref}
        type="text"
        role="searchbox"
        name={props.name}
        size="sm"
        value={props.value}
        aria-label={props.ariaLabel}
        placeholder={props.placeholder ?? gt`Search files`}
        data-workspace-focus-default
        spellCheck={false}
        onChange={(event) => props.onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229)
            return;
          if (props.value || event.repeat) {
            event.preventDefault();
            event.stopPropagation();
            if (props.value) props.onClose();
            return;
          }
          props.onClose();
          event.currentTarget.blur();
        }}
      />
    </InputGroup>
  );
}
