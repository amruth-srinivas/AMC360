import { Dropdown } from "primereact/dropdown";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { api } from "../lib/api";
import { cn } from "../lib/utils";
import type { CurrentUser, PresenceStatus } from "../store/auth-types";
import { useAuth } from "../store/use-auth";
import { UserAvatar } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Drawer } from "./ui/dialog";
import { useField } from "./ui/field-context";
import { FormField, FormSection } from "./ui/form-field";
import { DateInput } from "./ui/controls";
import { Input, PasswordInput, Textarea } from "./ui/input";
import { PRESENCE_OPTIONS } from "./ui/presence";
import { toast } from "./ui/toast";

const optionalUrl = z
  .string()
  .optional()
  .or(z.literal(""))
  .refine(
    (value) => {
      if (!value || !value.trim()) return true;
      try {
        const url = new URL(value.trim());
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Enter a valid URL (https://…)" },
  );

const profileSchema = z.object({
  name: z.string().min(2, "Name is required"),
  employee_id: z.string().optional().or(z.literal("")),
  email: z.string().email("Valid email is required"),
  phone: z.string().optional().or(z.literal("")),
  designation: z.string().optional().or(z.literal("")),
  birthday: z.string().optional().or(z.literal("")),
  status_presence: z.enum([
    "available",
    "busy",
    "do_not_disturb",
    "be_right_back",
    "away",
    "offline",
  ]),
  status_message: z.string().max(280).optional().or(z.literal("")),
  bio: z.string().max(500).optional().or(z.literal("")),
  linkedin_url: optionalUrl,
  github_url: optionalUrl,
  website_url: optionalUrl,
  password: z.string().min(8, "At least 8 characters").optional().or(z.literal("")),
});

type ProfileForm = z.infer<typeof profileSchema>;

function toFormValues(user: CurrentUser): ProfileForm {
  return {
    name: user.name,
    employee_id: user.employee_id ?? "",
    email: user.email,
    phone: user.phone ?? "",
    designation: user.designation ?? "",
    birthday: user.birthday ?? "",
    status_presence: (user.status_presence ?? "available") as PresenceStatus,
    status_message: user.status_message ?? "",
    bio: user.bio ?? "",
    linkedin_url: user.linkedin_url ?? "",
    github_url: user.github_url ?? "",
    website_url: user.website_url ?? "",
    password: "",
  };
}

export function EditProfileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user, setUser, bumpAvatarVersion } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [previewFileUrl, setPreviewFileUrl] = useState<string | null>(null);
  const [hasAvatar, setHasAvatar] = useState(Boolean(user?.has_avatar));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const displayAvatar = previewFileUrl;

  const form = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: user ? toFormValues(user) : undefined,
  });

  useEffect(() => {
    if (!open || !user) return;

    let cancelled = false;

    void (async () => {
      setLoading(true);
      form.reset(toFormValues(user));
      setHasAvatar(Boolean(user.has_avatar));
      setPreviewFileUrl(null);
      try {
        const me = await api.get<CurrentUser>("/auth/me");
        if (cancelled) return;
        form.reset(toFormValues(me));
        setHasAvatar(Boolean(me.has_avatar));
        setUser(me);
      } catch {
        // Fall back to cached session user.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      if (previewFileUrl) URL.revokeObjectURL(previewFileUrl);
    };
  }, [previewFileUrl]);

  async function handleAvatarPick(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be 5MB or smaller");
      return;
    }

    const localUrl = URL.createObjectURL(file);
    setPreviewFileUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return localUrl;
    });
    setHasAvatar(true);
    setUploadingAvatar(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const updated = await api.putForm<CurrentUser>("/auth/me/avatar", body);
      setUser(updated);
      setHasAvatar(Boolean(updated.has_avatar));
      bumpAvatarVersion();
      toast.success("Photo updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to upload photo");
      setHasAvatar(Boolean(user?.has_avatar));
    } finally {
      setUploadingAvatar(false);
      setPreviewFileUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }

  async function handleRemoveAvatar() {
    setUploadingAvatar(true);
    try {
      const updated = await api.delete<CurrentUser>("/auth/me/avatar");
      setUser(updated);
      setHasAvatar(false);
      bumpAvatarVersion();
      setPreviewFileUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      toast.success("Photo removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to remove photo");
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function onSubmit(values: ProfileForm) {
    setSaving(true);
    try {
      const payload: Record<string, string> = {
        name: values.name.trim(),
        email: values.email.trim(),
        employee_id: values.employee_id?.trim() ?? "",
        phone: values.phone?.trim() ?? "",
        designation: user?.role === "intern" ? "" : values.designation?.trim() ?? "",
        birthday: values.birthday?.trim() || "",
        status_presence: values.status_presence,
        status_message: values.status_message?.trim() ?? "",
        bio: values.bio?.trim() ?? "",
        linkedin_url: values.linkedin_url?.trim() ?? "",
        github_url: values.github_url?.trim() ?? "",
        website_url: values.website_url?.trim() ?? "",
      };
      if (values.password?.trim()) {
        payload.password = values.password.trim();
      }
      const updated = await api.put<CurrentUser>("/auth/me", {
        ...payload,
        birthday: payload.birthday || null,
      });
      setUser(updated);
      toast.success("Profile updated");
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update profile");
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (saving || uploadingAvatar) return;
    onOpenChange(false);
    form.reset();
    setPreviewFileUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }


  const busy = saving || uploadingAvatar;

  function textField(
    name: Exclude<keyof ProfileForm, "status_presence">,
    label: string,
    placeholder: string,
    extra: { required?: boolean; type?: string; maxLength?: number; wide?: boolean } = {},
  ) {
    const { required, wide, ...rest } = extra;
    return (
      <FormField label={label} required={required} error={form.formState.errors[name]?.message} className={wide ? "sm:col-span-2" : undefined}>
        <Controller control={form.control} name={name} render={({ field }) => <Input placeholder={placeholder} {...rest} {...field} />} />
      </FormField>
    );
  }

  return (
    <Drawer
      open={open}
      title="Edit profile"
      description="Photo, availability and account details."
      onHide={close}
      onSubmit={form.handleSubmit(onSubmit)}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" loading={saving} disabled={loading || uploadingAvatar}>Save changes</Button>
        </>
      }
    >
      {loading ? (
        <p className="flex items-center justify-center gap-2 py-12 text-[13px] text-gray-500">
          <i className="pi pi-spin pi-spinner" aria-hidden /> Loading profile
        </p>
      ) : (
        <>
          <div className="flex items-center gap-4 px-5 py-5">
            <UserAvatar
              name={form.watch("name") || user?.name || "User"}
              userId={user?.id}
              hasAvatar={hasAvatar}
              size="lg"
              src={displayAvatar}
              presence={form.watch("status_presence")}
              showPresence
              enlargeable
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                event.target.value = "";
                void handleAvatarPick(file);
              }}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" icon="pi pi-upload" loading={uploadingAvatar} onClick={() => fileInputRef.current?.click()}>
                  {hasAvatar ? "Change photo" : "Upload photo"}
                </Button>
                {hasAvatar ? (
                  <Button variant="ghost" size="sm" icon="pi pi-trash" className="text-rose-600" disabled={uploadingAvatar} onClick={() => void handleRemoveAvatar()}>
                    Remove
                  </Button>
                ) : null}
              </div>
              <p className="mt-1.5 text-xs text-gray-500">JPEG, PNG, WebP or GIF, up to 5 MB.</p>
            </div>
          </div>

          <FormSection title="Availability">
            <FormField label="Status">
              <Controller
                control={form.control}
                name="status_presence"
                render={({ field }) => <PresenceSelect value={field.value} onChange={field.onChange} />}
              />
            </FormField>
            {textField("status_message", "Status message", "e.g. In a meeting until 3pm", { maxLength: 280 })}
          </FormSection>

          <FormSection title="Account details" action={user?.role ? <Badge variant="neutral" format>{user.role}</Badge> : null}>
            {textField("name", "Name", "Full name", { required: true })}
            {textField("employee_id", "Employee ID", "Employee ID")}
            {textField("email", "Email", "name@company.com", { required: true, type: "email" })}
            {textField("phone", "Phone", "Phone number")}
            {user?.role === "intern" ? null : textField("designation", "Designation", "Designation", { wide: true })}
            <FormField label="Birthday" error={form.formState.errors.birthday?.message}>
              <Controller
                control={form.control}
                name="birthday"
                render={({ field }) => <DateInput value={field.value ?? ""} onChange={field.onChange} max={new Date().toISOString().slice(0, 10)} />}
              />
            </FormField>
            <FormField label="Bio" error={form.formState.errors.bio?.message} className="sm:col-span-2">
              <Controller
                control={form.control}
                name="bio"
                render={({ field }) => <Textarea rows={3} maxLength={500} placeholder="A short intro about your role and focus areas" {...field} />}
              />
            </FormField>
          </FormSection>

          <FormSection title="Links">
            {textField("linkedin_url", "LinkedIn", "https://linkedin.com/in/…")}
            {textField("github_url", "GitHub", "https://github.com/…")}
            {textField("website_url", "Website", "https://…", { wide: true })}
          </FormSection>

          <FormSection title="Security">
            <FormField label="New password" hint="Leave blank to keep your current password." error={form.formState.errors.password?.message}>
              <Controller
                control={form.control}
                name="password"
                render={({ field }) => <PasswordInput autoComplete="new-password" placeholder="At least 8 characters" {...field} />}
              />
            </FormField>
          </FormSection>
        </>
      )}
    </Drawer>
  );
}

function PresenceSelect({ value, onChange }: { value: PresenceStatus; onChange: (value: PresenceStatus) => void }) {
  const field = useField();
  const render = (option: (typeof PRESENCE_OPTIONS)[number] | undefined) =>
    option ? (
      <span className="flex items-center gap-2">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", option.dotClass)} />
        {option.label}
      </span>
    ) : null;
  return (
    <Dropdown
      inputId={field.id}
      className="w-full"
      value={value}
      options={PRESENCE_OPTIONS}
      optionLabel="label"
      optionValue="value"
      itemTemplate={render}
      valueTemplate={render}
      onChange={(event) => onChange(event.value)}
    />
  );
}
