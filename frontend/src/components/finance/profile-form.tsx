"use client";

import { Camera, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toAvatarDataUrl } from "@/lib/avatar";
import { authClient } from "@/lib/auth/client";
import { UserAvatar } from "./user-avatar";

export type ProfileLabels = {
  name: string;
  rename: string;
  save: string;
  cancel: string;
  saved: string;
  choose: string;
  change: string;
  remove: string;
  invalidImage: string;
  generic: string;
};

/**
 * Name, picture and email of the signed-in user, edited in place. The picture is cropped to a
 * square and shrunk in the browser, then stored with the user.
 *
 * @param name - Current name.
 * @param image - Current picture (data URL), if any.
 * @param hidden - Privacy mode: name and picture cannot be edited.
 * @param labels - Translated texts.
 */
export function ProfileForm({
  name,
  image,
  email,
  hidden,
  labels,
}: {
  name: string;
  image: string | null;
  email: string;
  hidden: boolean;
  labels: ProfileLabels;
}): React.JSX.Element {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  // why the buttons are disabled: the notice of the page
  const locked = hidden
    ? { disabled: true, "aria-describedby": "edit-locked" }
    : { disabled: pending };

  async function update(
    changes: { name?: string; image?: string | null },
    done: string,
  ): Promise<boolean> {
    setPending(true);
    setMessage(null);
    const { error } = await authClient.updateUser(changes);
    setPending(false);
    if (error) {
      setMessage({ text: labels.generic, ok: false });
      return false;
    }
    setMessage({ text: done, ok: true });
    router.refresh();
    return true;
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/"))
      return setMessage({ text: labels.invalidImage, ok: false });
    try {
      await update({ image: await toAvatarDataUrl(file) }, labels.saved);
    } catch {
      setMessage({ text: labels.invalidImage, ok: false });
    }
  }

  // the element to focus only exists once the other view is gone
  function openName(): void {
    setMessage(null);
    flushSync(() => setEditing(true));
    nameInput.current?.select();
  }

  function closeName(): void {
    flushSync(() => setEditing(false));
    pencil.current?.focus();
  }

  async function onRename(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get("name")).trim();
    if (!value) return nameInput.current?.focus();
    if (await update({ name: value }, labels.saved)) closeName();
  }

  const photo = image ? labels.change : labels.choose;
  return (
    <div className="flex items-center gap-3.5">
      <div className="relative shrink-0">
        <UserAvatar name={name} image={image} className="size-14 text-base" />
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          className="absolute -right-1 -bottom-1 rounded-full"
          title={photo}
          aria-label={photo}
          onClick={() => fileInput.current?.click()}
          {...locked}
        >
          <Camera aria-hidden />
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onFile}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* privacy mode may be switched on with the field already open */}
        {editing && !hidden ? (
          <form onSubmit={onRename} className="flex flex-wrap gap-1.5">
            <Input
              ref={nameInput}
              name="name"
              aria-label={labels.name}
              defaultValue={name}
              autoComplete="name"
              required
              className="min-w-0 flex-1 basis-44"
            />
            <Button type="submit" disabled={pending}>
              {labels.save}
            </Button>
            <Button type="button" variant="ghost" onClick={closeName}>
              {labels.cancel}
            </Button>
          </form>
        ) : (
          <p className="flex min-w-0 items-center gap-1">
            <span className="font-serif text-xl font-medium break-words">
              {name}
            </span>
            <Button
              ref={pencil}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={labels.rename}
              title={labels.rename}
              onClick={openName}
              {...locked}
            >
              <Pencil aria-hidden />
            </Button>
          </p>
        )}
        <p className="text-muted-foreground text-xs break-all">
          {email}
          {image && (
            <>
              {" · "}
              <button
                type="button"
                className="text-link focus-ring underline underline-offset-4 disabled:opacity-50"
                onClick={() => update({ image: null }, labels.saved)}
                {...locked}
              >
                {labels.remove}
              </button>
            </>
          )}
        </p>
        {message &&
          (message.ok ? (
            <p role="status" className="text-xs">
              {message.text}
            </p>
          ) : (
            <FieldError>{message.text}</FieldError>
          ))}
      </div>
    </div>
  );
}
