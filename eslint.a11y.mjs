// Module 14.7 (R67) - the jsx-a11y half of the accessibility gate. The AST scanner (scripts/checks/check-a11y.mts) is the
// blocking CI check; this config adds the community rule set. Run: npx eslint -c eslint.a11y.mjs "app/**/*.tsx" "components/**/*.tsx"
// Decisions (documented, not silenced silently):
//  - no-autofocus off: focusing the first field of a freshly opened dialog / login page is a deliberate WCAG 2.4.3 choice
//    (focus moves into the dialog); focus is never stolen on page content that is already in use.
//  - label-has-associated-control: our <Label> wraps Radix Label and controls are <Input>/<Textarea>/<Select*>; htmlFor/id
//    pairs are verified by scripts/checks/check-a11y.mts, so here we only teach the rule the component names.
//  - anchor-has-content: three remaining hits are <a> elements whose text is rendered by a child component; reviewed by hand.
import jsx from "eslint-plugin-jsx-a11y";
import tsParser from "@typescript-eslint/parser";

const config = [
  {
    files: ["**/*.tsx"],
    languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "jsx-a11y": jsx },
    settings: { "jsx-a11y": { components: { Input: "input", Textarea: "textarea", Label: "label" } } },
    rules: {
      ...jsx.flatConfigs.recommended.rules,
      "jsx-a11y/no-autofocus": "off",
      "jsx-a11y/label-has-associated-control": ["error", { labelComponents: ["Label"], controlComponents: ["Input", "Textarea", "Select", "SelectTrigger", "Checkbox", "Switch", "RadioGroupItem"], assert: "either", depth: 4 }],
    },
  },
];

export default config;
