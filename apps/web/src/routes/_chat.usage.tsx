import { createFileRoute } from "@tanstack/react-router";

// The chat layout keeps Usage mounted when it moves into a desktop window.
export const Route = createFileRoute("/_chat/usage")({
  component: () => null,
});
