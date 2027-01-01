import { useState } from "react";

import { api } from "../lib/api";
import { useAuth } from "../store/use-auth";
import type { CurrentUser } from "../store/auth-types";
import { Button } from "./ui/button";
import { DateInput } from "./ui/controls";
import { FormDialog } from "./ui/dialog";
import { FormField } from "./ui/form-field";
import { toast } from "./ui/toast";

const LATER_KEY = "chronos-birthday-later";

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function BirthdayPrompt() {
  const { user, setUser } = useAuth();
  const [birthday, setBirthday] = useState("");
  const [saving, setSaving] = useState(false);
  const [later, setLater] = useState(() => sessionStorage.getItem(LATER_KEY) === "1");

  const internNeedsProfile = user?.role === "intern" && !user.intern_profile_completed;
  const open = Boolean(user && !user.birthday && !later && !internNeedsProfile);

  const dismiss = () => {
    sessionStorage.setItem(LATER_KEY, "1");
    setLater(true);
  };

  const save = async () => {
    if (!birthday) {
      toast.error("Choose your birthday");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.put<CurrentUser>("/auth/me", { birthday });
      setUser(updated);
      sessionStorage.removeItem(LATER_KEY);
      toast.success("Birthday saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save birthday");
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      title="Add your birthday"
      onHide={dismiss}
      width={420}
      footer={
        <>
          <Button variant="outline" onClick={dismiss} disabled={saving}>
            Later
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            Save birthday
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-gray-600">Please add your birthday to your profile.</p>
      <FormField label="Birthday" required>
        <DateInput value={birthday} onChange={setBirthday} max={todayIso()} />
      </FormField>
    </FormDialog>
  );
}
