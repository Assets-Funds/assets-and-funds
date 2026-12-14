"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toAvatarDataUrl } from "@/lib/avatar";
import { authClient } from "@/lib/auth/client";
import { UserAvatar } from "./user-avatar";

export type ProfileLabels = {
  name: string;
  save: string;
  saved: string;
  photo: string;
  choose: string;
  change: string;
  remove: string;
  photoHint: string;
  invalidImage: string;
  generic: string;
};

/**
 * Name and profile picture of the signed-in user. The picture is cropped to a square and
 * shrunk in the browser, then stored with the user.
 *
 * @param name - Current name.
 * @param image - Current picture (data URL), if any.
 * @param labels - Translated texts.
 */
export function ProfileForm({
  name,
  image,
  labels,
}: {
  name: string;
  image: string | null;
  labels: ProfileLabels;
}): React.JSX.Element {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(
    null,
  );
  const [pending, setPending] = useState(false);

  async function update(
    changes: { name?: string; image?: string | null },
    done: string,
  ): Promise<void> {
    setPending(true);
    setMessage(null);
    const { error } = await authClient.updateUser(changes);
    setPending(false);
    if (error) return setMessage({ text: labels.generic, ok: false });
    setMessage({ text: done, ok: true });
    router.refresh();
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

  return (
    <FieldGroup>
      <Field>
        <FieldLabel>{labels.photo}</FieldLabel>
        <div className="flex items-center gap-4">
          <UserAvatar name={name} image={image} className="size-20 text-xl" />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => fileInput.current?.click()}
            >
              {image ? labels.change : labels.choose}
            </Button>
            {image && (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => update({ image: null }, labels.saved)}
              >
                {labels.remove}
              </Button>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={onFile}
          />
        </div>
        <FieldDescription>{labels.photoHint}</FieldDescription>
      </Field>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = String(
            new FormData(e.currentTarget).get("name"),
          ).trim();
          if (value) void update({ name: value }, labels.saved);
        }}
      >
        <Field>
          <FieldLabel htmlFor="profile-name">{labels.name}</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="profile-name"
              name="name"
              defaultValue={name}
              autoComplete="name"
              required
            />
            <Button type="submit" disabled={pending}>
              {labels.save}
            </Button>
          </div>
        </Field>
      </form>
      {message &&
        (message.ok ? (
          <p role="status" className="text-sm">
            {message.text}
          </p>
        ) : (
          <FieldError>{message.text}</FieldError>
        ))}
    </FieldGroup>
  );
}
