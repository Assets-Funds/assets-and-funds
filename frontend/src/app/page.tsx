import { redirect } from "next/navigation";

// shortcut: Resumen lands in its own milestone; until then the first screen is Cartera.
export default function Home(): never {
  redirect("/cartera");
}
