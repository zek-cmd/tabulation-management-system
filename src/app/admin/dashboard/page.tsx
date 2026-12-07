"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { toast, Toaster } from "sonner";
import { getApiUrl } from "@/lib/api";
import { describeOvertimeRule, formatLimit } from "@/lib/lateDeduction";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Gauge, Trophy, Edit, Trash2, Plus, Users, Key } from "lucide-react";
import { GenderOrderSelect } from "@/components/GenderOrderSelect";
import { PhaseEditor } from "@/components/PhaseEditor";
import { DEFAULT_PHASES, type EventPhase, storedPhases } from "@/lib/phases";

type EventSummary = {
  id: number;
  name: string;
  date: string;
  status: string;
  institutionName?: string;
  institutionAddress?: string;
  venue?: string;
  logoUrl?: string | null;
};

type User = {
  id: number;
  username: string;
  name: string;
  createdAt: string;
  createdBy: number | null;
  creator: {
    name: string;
    username: string;
  } | null;
};

export default function AdminDashboard() {
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editEvent, setEditEvent] = useState<EventSummary | null>(null);
  const [editEventName, setEditEventName] = useState("");
  const [editEventDate, setEditEventDate] = useState("");
  const [editInstitutionName, setEditInstitutionName] = useState("");
  const [editInstitutionAddress, setEditInstitutionAddress] = useState("");
  const [editVenue, setEditVenue] = useState("");
  const [editLogoUrl, setEditLogoUrl] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [editHasTwoPhases, setEditHasTwoPhases] = useState(false);
  // The phases this contest is run in, in the order the admin set them
  const [editPhases, setEditPhases] = useState<EventPhase[]>(DEFAULT_PHASES);
  // Phases that already hold scores: these cannot be deleted
  const [editLockedPhases, setEditLockedPhases] = useState<string[]>([]);
  const [editSeparateGenders, setEditSeparateGenders] = useState(false);
  // Order of the gender groups on the judges' live sheet, as "MIX,MALE,FEMALE"
  const [editGenderOrder, setEditGenderOrder] = useState("MALE,FEMALE,MIX");
  const [editEventType, setEditEventType] = useState("PAGEANT");
  const [editFinalistsCount, setEditFinalistsCount] = useState("");
  const [editTieBreakingStrategy, setEditTieBreakingStrategy] = useState("INCLUDE_TIES");
  const [editFormError, setEditFormError] = useState("");
  // Over-time rule of the event being edited: limit in minutes, penalty block
  // in seconds, points per block, and whether a started block counts.
  const [editTimeLimitMinutes, setEditTimeLimitMinutes] = useState("10");
  const [editPenaltyBlockSeconds, setEditPenaltyBlockSeconds] = useState("30");
  const [editPenaltyPointsPerBlock, setEditPenaltyPointsPerBlock] = useState("1");
  const [editPenaltyRoundUp, setEditPenaltyRoundUp] = useState(true);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<EventSummary | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [deleteError, setDeleteError] = useState("");

  // User management state
  const [users, setUsers] = useState<User[]>([]);
  const [createUserDialogOpen, setCreateUserDialogOpen] = useState(false);
  const [changePasswordDialogOpen, setChangePasswordDialogOpen] = useState(false);
  const [editUserDialogOpen, setEditUserDialogOpen] = useState(false);
  const [resetPasswordDialogOpen, setResetPasswordDialogOpen] = useState(false);
  const [deleteUserDialogOpen, setDeleteUserDialogOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [createUserError, setCreateUserError] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editName, setEditName] = useState("");
  const [editUserError, setEditUserError] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordError, setResetPasswordError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPasswordChange, setNewPasswordChange] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changePasswordError, setChangePasswordError] = useState("");
  const openEditDialog = async (event: EventSummary) => {
    setEditEvent(event);
    setEditEventName(event.name);
    setEditEventDate(event.date.slice(0, 10));
    setEditInstitutionName(event.institutionName || "");
    setEditInstitutionAddress(event.institutionAddress || "");
    setEditVenue(event.venue || "");
    setEditLogoUrl(event.logoUrl || null);
    
    // Fetch full event data to get the new fields
    try {
      const res = await fetch(getApiUrl(`/api/admin/events/${event.id}`));
      if (res.ok) {
        const fullEvent = await res.json();
        setEditHasTwoPhases(fullEvent.hasTwoPhases !== undefined ? fullEvent.hasTwoPhases : false);
        setEditPhases(storedPhases(fullEvent));
        setEditLockedPhases([]);
        // A phase that already carries scores must stay, so the scores are not orphaned
        fetch(getApiUrl(`/api/admin/events/${event.id}/phase-usage`))
          .then(r => (r.ok ? r.json() : { phases: [] }))
          .then((usage: { phases?: string[] }) => setEditLockedPhases(usage.phases || []))
          .catch(() => setEditLockedPhases([]));
        setEditEventType(fullEvent.eventType || "PAGEANT");
        setEditSeparateGenders(fullEvent.separateGenders || false);
        setEditGenderOrder(fullEvent.genderOrder || "MALE,FEMALE,MIX");
        setEditLogoUrl(fullEvent.logoUrl || null);
        setEditFinalistsCount(fullEvent.finalistsCount ? fullEvent.finalistsCount.toString() : "");
        setEditTieBreakingStrategy(fullEvent.tieBreakingStrategy || "INCLUDE_TIES");
        setEditTimeLimitMinutes(String(Math.round((fullEvent.timeLimitSeconds ?? 600) / 60 * 100) / 100));
        setEditPenaltyBlockSeconds(String(fullEvent.penaltyBlockSeconds ?? 30));
        setEditPenaltyPointsPerBlock(String(fullEvent.penaltyPointsPerBlock ?? 1));
        setEditPenaltyRoundUp(fullEvent.penaltyRoundUp !== false);
      }
    } catch (error) {
      console.error("Failed to fetch event details:", error);
      setEditHasTwoPhases(false);
      setEditPhases(DEFAULT_PHASES);
      setEditEventType("PAGEANT");
      setEditSeparateGenders(false);
      setEditGenderOrder("MALE,FEMALE,MIX");
      setEditFinalistsCount("");
      setEditTieBreakingStrategy("INCLUDE_TIES");
      setEditTimeLimitMinutes("10");
      setEditPenaltyBlockSeconds("30");
      setEditPenaltyPointsPerBlock("1");
      setEditPenaltyRoundUp(true);
    }

    setEditFormError("");
    setEditDialogOpen(true);
  };

  const handleLogoUpload = async (eventId: number, file: File) => {
    setLogoUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("eventId", String(eventId));
      const res = await fetch(getApiUrl("/api/admin/logo"), { method: "POST", body });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to upload logo");
        return;
      }
      setEditLogoUrl(data.logoUrl);
      toast.success("Logo updated");
      setRefreshEvents(k => k + 1);
    } catch {
      toast.error("Failed to upload logo");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoRemove = async (eventId: number) => {
    setLogoUploading(true);
    try {
      const res = await fetch(getApiUrl(`/api/admin/logo?eventId=${eventId}`), { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to remove logo");
        return;
      }
      setEditLogoUrl(null);
      toast.success("Logo removed");
      setRefreshEvents(k => k + 1);
    } catch {
      toast.error("Failed to remove logo");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleEditEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEvent) return;
    setEditFormError("");
    const res = await fetch(getApiUrl(`/api/admin/events/${editEvent.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        name: editEventName, 
        date: editEventDate, 
        institutionName: editInstitutionName, 
        institutionAddress: editInstitutionAddress, 
        venue: editVenue,
        hasTwoPhases: editHasTwoPhases,
        phases: editPhases,
        eventType: editEventType,
        // Gender splitting only makes sense for a pageant
        separateGenders: editEventType === "PAGEANT" ? editSeparateGenders : false,
        genderOrder: editGenderOrder,
        finalistsCount: editFinalistsCount ? parseInt(editFinalistsCount) : undefined,
        tieBreakingStrategy: editTieBreakingStrategy,
        timeLimitSeconds: Math.round(Number(editTimeLimitMinutes) * 60),
        penaltyBlockSeconds: Number(editPenaltyBlockSeconds),
        penaltyPointsPerBlock: Number(editPenaltyPointsPerBlock),
        penaltyRoundUp: editPenaltyRoundUp
      }),
    });
    if (res.ok) {
      setEditDialogOpen(false);
      setEditEvent(null);
      setEditTieBreakingStrategy("INCLUDE_TIES");
      toast.success('Event updated successfully');
      setRefreshEvents(k => k + 1);
    } else {
      setEditFormError("Failed to update event");
      toast.error('Failed to update event');
    }
  };

  const handleDeleteClick = (event: EventSummary) => {
    setEventToDelete(event);
    setDeleteDialogOpen(true);
    setDeleteConfirmInput("");
    setDeleteError("");
  };

  const handleConfirmDelete = async () => {
    if (!eventToDelete) return;
    if (deleteConfirmInput !== eventToDelete.name) {
      setDeleteError("Event name does not match. Please type the event name exactly to confirm deletion.");
      return;
    }
    const res = await fetch(getApiUrl(`/api/admin/events/${eventToDelete.id}`), {
      method: "DELETE",
    });
    if (res.ok) {
      setEvents(events => events.filter(e => e.id !== eventToDelete.id));
      setDeleteDialogOpen(false);
      setEventToDelete(null);
      setDeleteConfirmInput("");
      setDeleteError("");
      toast.success('Event deleted successfully');
      setRefreshEvents(k => k + 1);
    } else {
      setDeleteDialogOpen(false);
      setEventToDelete(null);
      setDeleteConfirmInput("");
      setDeleteError("");
      toast.error('Failed to delete event');
    }
  };
  const [refreshEvents, setRefreshEvents] = useState(0);
  // Event ids whose ACTIVE/INACTIVE switch is mid-save. The switch is greyed out
  // until the server answers, so a second click cannot fight the first one.
  const [statusSaving, setStatusSaving] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const [newEventName, setNewEventName] = useState("");
  const [newEventDate, setNewEventDate] = useState("");
  const [newInstitutionName, setNewInstitutionName] = useState("");
  const [newInstitutionAddress, setNewInstitutionAddress] = useState("");
  const [newVenue, setNewVenue] = useState("");
  // Logo picked before the event exists: it is uploaded right after saving
  const [newLogoFile, setNewLogoFile] = useState<File | null>(null);
  const [newLogoPreview, setNewLogoPreview] = useState<string | null>(null);
  const [newHasTwoPhases, setNewHasTwoPhases] = useState(false);
  const [newPhases, setNewPhases] = useState<EventPhase[]>(DEFAULT_PHASES);
  const [newSeparateGenders, setNewSeparateGenders] = useState(false);
  // Order of the gender groups on the judges' live sheet, as "MIX,MALE,FEMALE"
  const [newGenderOrder, setNewGenderOrder] = useState("MALE,FEMALE,MIX");
  const [newEventType, setNewEventType] = useState("PAGEANT");
  const [newFinalistsCount, setNewFinalistsCount] = useState("");
  const [newTieBreakingStrategy, setNewTieBreakingStrategy] = useState("INCLUDE_TIES");
  // Over-time rule for a new event. Starts on the Jingle Beats rule.
  const [newTimeLimitMinutes, setNewTimeLimitMinutes] = useState("10");
  const [newPenaltyBlockSeconds, setNewPenaltyBlockSeconds] = useState("30");
  const [newPenaltyPointsPerBlock, setNewPenaltyPointsPerBlock] = useState("1");
  const [newPenaltyRoundUp, setNewPenaltyRoundUp] = useState(true);
  const [formError, setFormError] = useState("");
  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const res = await fetch(getApiUrl("/api/admin/events"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        name: newEventName, 
        date: newEventDate, 
        institutionName: newInstitutionName, 
        institutionAddress: newInstitutionAddress, 
        venue: newVenue,
        hasTwoPhases: newHasTwoPhases,
        phases: newPhases,
        eventType: newEventType,
        // Gender splitting only makes sense for a pageant
        separateGenders: newEventType === "PAGEANT" ? newSeparateGenders : false,
        genderOrder: newGenderOrder,
        finalistsCount: newFinalistsCount ? parseInt(newFinalistsCount) : undefined,
        tieBreakingStrategy: newTieBreakingStrategy,
        timeLimitSeconds: Math.round(Number(newTimeLimitMinutes) * 60),
        penaltyBlockSeconds: Number(newPenaltyBlockSeconds),
        penaltyPointsPerBlock: Number(newPenaltyPointsPerBlock),
        penaltyRoundUp: newPenaltyRoundUp
      }),
    });
    if (res.ok) {
      // The event now has an id, so the picked logo can be attached to it
      if (newLogoFile) {
        try {
          const created = await res.json();
          const body = new FormData();
          body.append("file", newLogoFile);
          body.append("eventId", String(created.id));
          const logoRes = await fetch(getApiUrl("/api/admin/logo"), { method: "POST", body });
          if (!logoRes.ok) {
            const logoData = await logoRes.json().catch(() => ({}));
            toast.error(logoData.error || "Event saved, but the logo upload failed");
          }
        } catch {
          toast.error("Event saved, but the logo upload failed");
        }
      }
      setOpen(false);
      setNewEventName("");
      setNewEventDate("");
      setNewInstitutionName("");
      setNewInstitutionAddress("");
      setNewVenue("");
      setNewLogoFile(null);
      setNewLogoPreview(null);
      setNewHasTwoPhases(false);
      setNewPhases(DEFAULT_PHASES);
      setNewEventType("PAGEANT");
      setNewSeparateGenders(false);
      setNewGenderOrder("MALE,FEMALE,MIX");
      setNewFinalistsCount("");
      setNewTieBreakingStrategy("INCLUDE_TIES");
      setNewTimeLimitMinutes("10");
      setNewPenaltyBlockSeconds("30");
      setNewPenaltyPointsPerBlock("1");
      setNewPenaltyRoundUp(true);
      setFormError("");
      toast.success('Event created successfully');
      const refreshed = await fetch(getApiUrl("/api/admin/events")).then(r => r.json());
      setEvents(refreshed);
    } else {
      setFormError("Failed to create event");
      toast.error('Failed to create event');
    }
  };
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchEvents() {
      const res = await fetch(getApiUrl("/api/admin/events")).then(r => r.json());
      setEvents(res);
      setLoading(false);
    }
    fetchEvents();
  }, [refreshEvents]);

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await fetch(getApiUrl("/api/admin/users"));
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      }
    } catch (error) {
      console.error("Error fetching users:", error);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateUserError("");

    if (!newUsername || !newPassword || !newName) {
      setCreateUserError("All fields are required");
      return;
    }

    try {
      const res = await fetch(getApiUrl("/api/admin/users"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          password: newPassword,
          name: newName,
        }),
      });

      if (res.ok) {
        toast.success("User created successfully");
        setCreateUserDialogOpen(false);
        setNewUsername("");
        setNewPassword("");
        setNewName("");
        setCreateUserError("");
        fetchUsers();
      } else {
        const data = await res.json();
        setCreateUserError(data.error || "Failed to create user");
        toast.error(data.error || "Failed to create user");
      }
    } catch (error) {
      console.error("Error creating user:", error);
      setCreateUserError("Failed to create user");
      toast.error("Failed to create user");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePasswordError("");

    if (!currentPassword || !newPasswordChange || !confirmPassword) {
      setChangePasswordError("All fields are required");
      return;
    }

    if (newPasswordChange !== confirmPassword) {
      setChangePasswordError("New passwords do not match");
      return;
    }

    try {
      const res = await fetch(getApiUrl("/api/admin/change-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword: newPasswordChange,
        }),
      });

      if (res.ok) {
        toast.success("Password changed successfully");
        setChangePasswordDialogOpen(false);
        setCurrentPassword("");
        setNewPasswordChange("");
        setConfirmPassword("");
        setChangePasswordError("");
      } else {
        const data = await res.json();
        setChangePasswordError(data.error || "Failed to change password");
        toast.error(data.error || "Failed to change password");
      }
    } catch (error) {
      console.error("Error changing password:", error);
      setChangePasswordError("Failed to change password");
      toast.error("Failed to change password");
    }
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setEditUserError("");

    try {
      const res = await fetch(getApiUrl(`/api/admin/users/${selectedUser.id}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: editUsername,
          name: editName,
        }),
      });

      if (res.ok) {
        toast.success("User updated successfully");
        setEditUserDialogOpen(false);
        setSelectedUser(null);
        setEditUsername("");
        setEditName("");
        setEditUserError("");
        fetchUsers();
      } else {
        const data = await res.json();
        setEditUserError(data.error || "Failed to update user");
        toast.error(data.error || "Failed to update user");
      }
    } catch (error) {
      console.error("Error updating user:", error);
      setEditUserError("Failed to update user");
      toast.error("Failed to update user");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setResetPasswordError("");

    if (!resetPassword) {
      setResetPasswordError("Password is required");
      return;
    }

    try {
      const res = await fetch(getApiUrl(`/api/admin/users/${selectedUser.id}/reset-password`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: resetPassword,
        }),
      });

      if (res.ok) {
        toast.success("Password reset successfully");
        setResetPasswordDialogOpen(false);
        setSelectedUser(null);
        setResetPassword("");
        setResetPasswordError("");
      } else {
        const data = await res.json();
        setResetPasswordError(data.error || "Failed to reset password");
        toast.error(data.error || "Failed to reset password");
      }
    } catch (error) {
      console.error("Error resetting password:", error);
      setResetPasswordError("Failed to reset password");
      toast.error("Failed to reset password");
    }
  };

  const handleDeleteUser = async () => {
    if (!selectedUser) return;

    try {
      const res = await fetch(getApiUrl(`/api/admin/users/${selectedUser.id}`), {
        method: "DELETE",
      });

      if (res.ok) {
        toast.success("User deleted successfully");
        setDeleteUserDialogOpen(false);
        setSelectedUser(null);
        fetchUsers();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to delete user");
      }
    } catch (error) {
      console.error("Error deleting user:", error);
      toast.error("Failed to delete user");
    }
  };

  const openEditUserDialog = (user: User) => {
    setSelectedUser(user);
    setEditUsername(user.username);
    setEditName(user.name);
    setEditUserError("");
    setEditUserDialogOpen(true);
  };

  const openResetPasswordDialog = (user: User) => {
    setSelectedUser(user);
    setResetPassword("");
    setResetPasswordError("");
    setResetPasswordDialogOpen(true);
  };

  const openDeleteUserDialog = (user: User) => {
    setSelectedUser(user);
    setDeleteUserDialogOpen(true);
  };

  return (
    <div className="min-h-screen bg-muted flex items-start justify-center p-2 sm:px-4 h-[90vh]">
      {/* Main Content */}
      <div className="w-full max-w-4xl h-full flex flex-col">
        <Card className="h-full min-h-0 flex flex-col">
          <CardHeader className="sticky top-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-10 border-b flex-shrink-0 flex justify-between items-center gap-0">
            <div className="flex items-center justify-between w-full">
              <CardTitle className="flex items-center gap-2">
                <Gauge className="w-5 h-5" /> Dashboard
              </CardTitle>
              <div className="flex gap-2">
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline">
                      <Users className="w-4 h-4" />
                      <span className="hidden md:inline">Users</span>
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="right" className="overflow-y-auto p-4">
                    <SheetHeader>
                      <SheetTitle className="flex items-center gap-2">
                        <Users className="w-5 h-5" />
                        User Management
                      </SheetTitle>
                    </SheetHeader>
                    <div className="mt-6 space-y-6">
                      {/* Action Buttons */}
                      <div className="flex gap-2">
                        <Dialog open={changePasswordDialogOpen} onOpenChange={setChangePasswordDialogOpen}>
                          <DialogTrigger asChild>
                            <Button variant="outline" size="sm" className="flex-1">
                              <Key className="w-4 h-4 mr-2" />
                              Change Password
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-[425px]">
                            <DialogHeader>
                              <DialogTitle className="flex items-center gap-2">
                                <Key className="w-5 h-5" />
                                Change Password
                              </DialogTitle>
                            </DialogHeader>
                            <form onSubmit={handleChangePassword} className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium mb-1">Current Password</label>
                                <Input
                                  type="password"
                                  value={currentPassword}
                                  onChange={(e) => setCurrentPassword(e.target.value)}
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">New Password</label>
                                <Input
                                  type="password"
                                  value={newPasswordChange}
                                  onChange={(e) => setNewPasswordChange(e.target.value)}
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">Confirm New Password</label>
                                <Input
                                  type="password"
                                  value={confirmPassword}
                                  onChange={(e) => setConfirmPassword(e.target.value)}
                                  required
                                />
                              </div>
                              {changePasswordError && (
                                <p className="text-sm text-destructive">{changePasswordError}</p>
                              )}
                              <div className="flex justify-end gap-2">
                                <DialogClose asChild>
                                  <Button type="button" variant="outline">
                                    Cancel
                                  </Button>
                                </DialogClose>
                                <Button type="submit">Change Password</Button>
                              </div>
                            </form>
                          </DialogContent>
                        </Dialog>
                        <Dialog open={createUserDialogOpen} onOpenChange={setCreateUserDialogOpen}>
                          <DialogTrigger asChild>
                            <Button size="sm" className="flex-1">
                              <Plus className="w-4 h-4 mr-2" />
                              Add User
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-[425px]">
                            <DialogHeader>
                              <DialogTitle className="flex items-center gap-2">
                                <Plus className="w-5 h-5" />
                                Create New User
                              </DialogTitle>
                            </DialogHeader>
                            <form onSubmit={handleCreateUser} className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium mb-1">Full Name</label>
                                <Input
                                  type="text"
                                  value={newName}
                                  onChange={(e) => setNewName(e.target.value)}
                                  placeholder="Enter full name"
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">Username</label>
                                <Input
                                  type="text"
                                  value={newUsername}
                                  onChange={(e) => setNewUsername(e.target.value)}
                                  placeholder="Enter username"
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">Password</label>
                                <Input
                                  type="password"
                                  value={newPassword}
                                  onChange={(e) => setNewPassword(e.target.value)}
                                  placeholder="Enter password"
                                  required
                                />
                              </div>
                              {createUserError && <p className="text-sm text-destructive">{createUserError}</p>}
                              <div className="flex justify-end gap-2">
                                <DialogClose asChild>
                                  <Button type="button" variant="outline">
                                    Cancel
                                  </Button>
                                </DialogClose>
                                <Button type="submit">Create User</Button>
                              </div>
                            </form>
                          </DialogContent>
                        </Dialog>
                      </div>
                      
                      {/* Users List */}
                      <div className="space-y-2">
                        {users.length === 0 ? (
                          <div className="text-center p-8 text-muted-foreground border rounded-lg">
                            No users found
                          </div>
                        ) : (
                          users.map((user) => (
                            <div key={user.id} className="border rounded-lg p-3 hover:bg-muted/50 flex items-center justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <div className="font-medium truncate">{user.username}</div>
                              </div>
                              <div className="flex gap-1">
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 p-0"
                                  onClick={() => openEditUserDialog(user)}
                                  title="Edit user"
                                >
                                  <Edit className="w-4 h-4" />
                                </Button>
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 p-0"
                                  onClick={() => openResetPasswordDialog(user)}
                                  title="Reset password"
                                >
                                  <Key className="w-4 h-4" />
                                </Button>
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                                  onClick={() => openDeleteUserDialog(user)}
                                  title="Delete user"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      {/* Edit User Dialog */}
                      <Dialog open={editUserDialogOpen} onOpenChange={setEditUserDialogOpen}>
                        <DialogContent className="sm:max-w-[425px]">
                          <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                              <Edit className="w-5 h-5" />
                              Edit User
                            </DialogTitle>
                          </DialogHeader>
                          <form onSubmit={handleEditUser} className="space-y-4">
                            <div>
                              <label className="block text-sm font-medium mb-1">Username</label>
                              <Input
                                type="text"
                                value={editUsername}
                                onChange={(e) => setEditUsername(e.target.value)}
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium mb-1">Full Name</label>
                              <Input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                required
                              />
                            </div>
                            {editUserError && <p className="text-sm text-destructive">{editUserError}</p>}
                            <div className="flex justify-end gap-2">
                              <DialogClose asChild>
                                <Button type="button" variant="outline">
                                  Cancel
                                </Button>
                              </DialogClose>
                              <Button type="submit">Save Changes</Button>
                            </div>
                          </form>
                        </DialogContent>
                      </Dialog>

                      {/* Reset Password Dialog */}
                      <Dialog open={resetPasswordDialogOpen} onOpenChange={setResetPasswordDialogOpen}>
                        <DialogContent className="sm:max-w-[425px]">
                          <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                              <Key className="w-5 h-5" />
                              Reset Password for {selectedUser?.username}
                            </DialogTitle>
                          </DialogHeader>
                          <form onSubmit={handleResetPassword} className="space-y-4">
                            <div>
                              <label className="block text-sm font-medium mb-1">New Password</label>
                              <Input
                                type="password"
                                value={resetPassword}
                                onChange={(e) => setResetPassword(e.target.value)}
                                placeholder="Enter new password"
                                required
                              />
                            </div>
                            {resetPasswordError && <p className="text-sm text-destructive">{resetPasswordError}</p>}
                            <div className="flex justify-end gap-2">
                              <DialogClose asChild>
                                <Button type="button" variant="outline">
                                  Cancel
                                </Button>
                              </DialogClose>
                              <Button type="submit">Reset Password</Button>
                            </div>
                          </form>
                        </DialogContent>
                      </Dialog>

                      {/* Delete User Dialog */}
                      <AlertDialog open={deleteUserDialogOpen} onOpenChange={setDeleteUserDialogOpen}>
                        <AlertDialogContent className="sm:max-w-[425px]">
                          <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2">
                              <Trash2 className="w-5 h-5 text-destructive" />
                              Delete User
                            </AlertDialogTitle>
                          </AlertDialogHeader>
                          <div className="mb-4">
                            Are you sure you want to delete user <span className="font-semibold">{selectedUser?.username}</span>?
                            <br />
                            <span className="text-destructive font-semibold">This action cannot be undone.</span>
                          </div>
                          <div className="flex gap-2 justify-end">
                            <AlertDialogCancel asChild>
                              <Button type="button" variant="outline">Cancel</Button>
                            </AlertDialogCancel>
                            <AlertDialogAction asChild>
                              <Button type="button" variant="destructive" onClick={handleDeleteUser}>
                                Delete
                              </Button>
                            </AlertDialogAction>
                          </div>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </SheetContent>
                </Sheet>
                <Dialog open={open} onOpenChange={setOpen}>
                  <DialogTrigger asChild>
                    <Button variant="default">
                      <Plus className="w-4 h-4" /> <span className="hidden md:inline">New Event</span>
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md w-full">
                  <DialogHeader>
                    <DialogTitle>New Event</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={handleAddEvent} className="space-y-4">
                    <div>
                      <Input
                        placeholder="Event Name"
                        value={newEventName}
                        onChange={e => setNewEventName(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <Input
                        placeholder="Institution Name"
                        value={newInstitutionName}
                        onChange={e => setNewInstitutionName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Input
                        placeholder="Institution Address"
                        value={newInstitutionAddress}
                        onChange={e => setNewInstitutionAddress(e.target.value)}
                      />
                    </div>
                    <div>
                      <Input
                        placeholder="Venue"
                        value={newVenue}
                        onChange={e => setNewVenue(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">Institution Logo</label>
                      <div className="mt-2 flex items-center gap-3">
                        <img
                          src={
                            newLogoPreview
                              ? newLogoPreview
                              : `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/favicon.ico`
                          }
                          alt="Institution logo"
                          className="h-16 w-16 rounded border object-contain bg-white"
                        />
                        <div className="flex flex-col gap-2">
                          <input
                            id="new-logo-input"
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
                            className="hidden"
                            onChange={e => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              if (newLogoPreview) URL.revokeObjectURL(newLogoPreview);
                              setNewLogoFile(file);
                              setNewLogoPreview(URL.createObjectURL(file));
                            }}
                          />
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => document.getElementById("new-logo-input")?.click()}
                            >
                              Choose Logo
                            </Button>
                            {newLogoPreview && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  URL.revokeObjectURL(newLogoPreview);
                                  setNewLogoFile(null);
                                  setNewLogoPreview(null);
                                }}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            PNG, JPG, WEBP or SVG, up to 2 MB. Used on printed results.
                          </span>
                        </div>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="event-type" className="text-sm font-medium">Event Category</label>
                      <Select value={newEventType} onValueChange={setNewEventType}>
                        <SelectTrigger id="event-type">
                          <SelectValue placeholder="Select event category" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PAGEANT">Pageant (with gender and grade/section)</SelectItem>
                          <SelectItem value="GENERAL">General (drum and lyre, choral, etc.)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {newEventType === "PAGEANT" && (
                      <div className="flex items-center space-x-2">
                        <Switch
                          id="separate-genders"
                          checked={newSeparateGenders}
                          onCheckedChange={setNewSeparateGenders}
                        />
                        <label htmlFor="separate-genders" className="text-sm font-medium">
                          Separate judging by gender (Male/Female/Mix)
                        </label>
                      </div>
                    )}
                    {newEventType === "PAGEANT" && newSeparateGenders && (
                      <div className="space-y-1">
                        <label htmlFor="gender-order" className="text-sm font-medium">
                          Order of the gender groups on the judges&apos; sheet
                        </label>
                        <GenderOrderSelect id="gender-order" value={newGenderOrder} onChange={setNewGenderOrder} />
                        <p className="text-xs text-muted-foreground">
                          The first group picked appears at the top of the live scoring sheet.
                        </p>
                      </div>
                    )}
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="has-two-phases"
                        checked={newHasTwoPhases}
                        onCheckedChange={setNewHasTwoPhases}
                      />
                      <label htmlFor="has-two-phases" className="text-sm font-medium">
                        Contest has more than one phase
                      </label>
                    </div>
                    <PhaseEditor value={newPhases} onChange={setNewPhases} />
                    {newHasTwoPhases && (
                      <div>
                        <Input
                          type="number"
                          placeholder="Number of finalists advancing to final phase"
                          value={newFinalistsCount}
                          onChange={e => setNewFinalistsCount(e.target.value)}
                          min="1"
                          max="20"
                        />
                      </div>
                    )}
                    {newHasTwoPhases && (
                      <div>
                        <label htmlFor="tie-breaking-strategy" className="text-sm font-medium">
                          Tie-breaking Strategy for Finalists Selection
                        </label>
                        <Select value={newTieBreakingStrategy} onValueChange={setNewTieBreakingStrategy}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select tie-breaking strategy" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="INCLUDE_TIES">Include Ties (Allow more finalists if tied)</SelectItem>
                            <SelectItem value="TOTAL_SCORE">Use Total Score as Tiebreaker</SelectItem>
                            <SelectItem value="CONTESTANT_NUMBER">Use Contestant Number as Tiebreaker</SelectItem>
                            <SelectItem value="MANUAL_SELECTION">Manual Selection Required</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div>
                      <label htmlFor="event-type" className="text-sm font-medium">Event Category</label>
                      <Select value={newEventType} onValueChange={setNewEventType}>
                        <SelectTrigger id="event-type">
                          <SelectValue placeholder="Select event category" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PAGEANT">Pageant (with gender and grade/section)</SelectItem>
                          <SelectItem value="GENERAL">General (drum and lyre, choral, etc.)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="separate-genders"
                        checked={newSeparateGenders}
                        onCheckedChange={setNewSeparateGenders}
                      />
                      <label htmlFor="separate-genders" className="text-sm font-medium">
                        Separate judging by gender (Male/Female/Mix)
                      </label>
                    </div>
                    {newSeparateGenders && (
                      <div className="space-y-1">
                        <label htmlFor="gender-order" className="text-sm font-medium">
                          Order of the gender groups on the judges&apos; sheet
                        </label>
                        <GenderOrderSelect id="gender-order" value={newGenderOrder} onChange={setNewGenderOrder} />
                        <p className="text-xs text-muted-foreground">
                          The first group picked appears at the top of the live scoring sheet.
                        </p>
                      </div>
                    )}
                    <div>
                      <Input
                        type="date"
                        value={newEventDate}
                        onChange={e => setNewEventDate(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-2 rounded-md border p-3">
                      <div className="text-sm font-semibold">Over-time deduction</div>
                      <div className="text-xs text-muted-foreground">
                        How long a performance may run before points are taken off, and how
                        much each block of over-time costs.
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-xs font-medium" htmlFor="new-time-limit">Time limit (minutes)</label>
                          <Input
                            id="new-time-limit"
                            type="number"
                            step="0.5"
                            min="0.5"
                            value={newTimeLimitMinutes}
                            onChange={e => setNewTimeLimitMinutes(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium" htmlFor="new-penalty-block">Block size (seconds)</label>
                          <Input
                            id="new-penalty-block"
                            type="number"
                            min="1"
                            value={newPenaltyBlockSeconds}
                            onChange={e => setNewPenaltyBlockSeconds(e.target.value)}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-medium" htmlFor="new-penalty-points">Points per block</label>
                        <Input
                          id="new-penalty-points"
                          type="number"
                          step="0.5"
                          min="0"
                          value={newPenaltyPointsPerBlock}
                          onChange={e => setNewPenaltyPointsPerBlock(e.target.value)}
                        />
                      </div>
                      <div className="flex items-center space-x-2">
                        <Switch
                          id="new-penalty-round-up"
                          checked={newPenaltyRoundUp}
                          onCheckedChange={setNewPenaltyRoundUp}
                        />
                        <label htmlFor="new-penalty-round-up" className="text-xs font-medium">
                          Count a started block (off = only completed blocks count)
                        </label>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {describeOvertimeRule({
                          timeLimitSeconds: Number(newTimeLimitMinutes) * 60,
                          penaltyBlockSeconds: Number(newPenaltyBlockSeconds),
                          penaltyPointsPerBlock: Number(newPenaltyPointsPerBlock),
                          penaltyRoundUp: newPenaltyRoundUp
                        })}
                      </div>
                    </div>
                    {formError && <div className="text-destructive text-sm">{formError}</div>}
                    <div className="flex gap-2 justify-end">
                      <DialogClose asChild>
                        <Button type="button" variant="outline">Cancel</Button>
                      </DialogClose>
                      <Button type="submit">Create Event</Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
            </div>
          </CardHeader>
          <CardContent className="overflow-y-auto h-[calc(90vh-180px)]">
            {loading ? (
              <div className="text-center py-8">Loading events...</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {events.length === 0 ? (
                  <div className="col-span-2 text-center text-muted-foreground py-8">No events found.</div>
                ) : (
                  events.map(event => (
                    <Card
                      key={event.id}
                      className={`transition-all border shadow-sm p-2 cursor-pointer
                        ${event.status && event.status.toLowerCase() === 'active'
                          ? 'border-green-400 bg-green-50/60'
                          : 'border-muted-foreground/30 bg-muted/50 opacity-70 hover:opacity-100'}
                      `}
                      onClick={() => {
                        // Don't navigate if any dialogs are open
                        if (editDialogOpen || deleteDialogOpen) return;
                        const basePath = typeof window !== 'undefined' ? window.location.pathname.split('/admin')[0] : '';
                        window.location.href = `${basePath}/admin/events/${event.id}`;
                      }}
                    >
                      <CardHeader className="p-1 pb-0 relative">
                        <div className="flex items-center gap-1">
                          <CardTitle className={`flex items-center gap-1 text-sm font-semibold
                            ${event.status && event.status.toLowerCase() === 'active' ? 'text-green-700' : 'text-muted-foreground'}
                          `}>
                            {event.status && event.status.toLowerCase() === 'active' ? (
                              <Trophy className="w-4 h-4 text-green-600" />
                            ) : (
                              <Trophy className="w-4 h-4 text-muted-foreground" />
                            )}
                            <span>{event.name}</span>
                          </CardTitle>
                        </div>
                        <div className="mt-0.5">
                          <span className="text-xs text-muted-foreground">
                            {new Date(event.date).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })} • {event.venue}
                          </span>
                        </div>
                        <div className="mt-0.5">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${event.status && event.status.toUpperCase() === "ACTIVE" ? "text-green-700" : "text-muted-foreground"}`}
                          >
                            <span
                              className={`inline-block w-1.5 h-1.5 rounded-full ${event.status && event.status.toUpperCase() === "ACTIVE" ? "bg-green-500" : "bg-gray-400"}`}
                            />
                            {event.status && event.status.toUpperCase() === "ACTIVE" ? "Active" : "Inactive"}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between w-full">
                          <div className="flex items-center gap-1">
                            <Switch
                              checked={event.status && event.status.toUpperCase() === "ACTIVE" ? true : false}
                              disabled={statusSaving.includes(event.id)}
                              onCheckedChange={async (checked) => {
                                const nextStatus = checked ? "ACTIVE" : "INACTIVE";
                                setStatusSaving(ids => [...ids, event.id]);
                                // The new status shows on the card straight away,
                                // so the switch cannot look stuck while saving.
                                setEvents(current => current.map(e => e.id === event.id ? { ...e, status: nextStatus } : e));
                                try {
                                  const res = await fetch(getApiUrl(`/api/admin/events/${event.id}`), {
                                    method: "PUT",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      name: event.name,
                                      date: event.date,
                                      status: nextStatus,
                                      institutionName: event.institutionName,
                                      institutionAddress: event.institutionAddress,
                                      venue: event.venue
                                    })
                                  });
                                  if (!res.ok) {
                                    throw new Error("Failed to update event status");
                                  }
                                  toast.success(nextStatus === "ACTIVE" ? "Event activated" : "Event deactivated");
                                } catch {
                                  // Put the card back the way it was on failure.
                                  setEvents(current => current.map(e => e.id === event.id ? { ...e, status: event.status } : e));
                                  toast.error("Failed to update event status");
                                } finally {
                                  setStatusSaving(ids => ids.filter(id => id !== event.id));
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span className={`text-xs font-medium ml-2 ${event.status && event.status.toUpperCase() === "ACTIVE" ? "text-green-700" : "text-muted-foreground"}`}>
                              {event.status && event.status.toUpperCase() === "ACTIVE" ? "Active" : "Inactive"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button variant="outline" onClick={e => {e.stopPropagation(); openEditDialog(event);}} className="flex items-center gap-1" size="sm"><Edit className="w-4 h-4" /></Button>
                            <Button variant="destructive" onClick={e => {e.stopPropagation(); handleDeleteClick(event);}} size="sm"><Trash2 className="w-4 h-4" /></Button>
                          </div>
                        </div>
                        {/* Edit Event Dialog - only open for selected event */}
                        {editDialogOpen && editEvent?.id === event.id && (
                          <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
                            <DialogContent className="max-w-md w-full">
                              <DialogHeader>
                                <DialogTitle>Edit Event</DialogTitle>
                              </DialogHeader>
                              <form onSubmit={handleEditEvent} className="space-y-4">
                                <div>
                                  <Input
                                    placeholder="Event Name"
                                    value={editEventName}
                                    onChange={e => setEditEventName(e.target.value)}
                                    required
                                  />
                                </div>
                                <div>
                                  <Input
                                    placeholder="Institution Name"
                                    value={editInstitutionName}
                                    onChange={e => setEditInstitutionName(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <Input
                                    placeholder="Institution Address"
                                    value={editInstitutionAddress}
                                    onChange={e => setEditInstitutionAddress(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <Input
                                    placeholder="Venue"
                                    value={editVenue}
                                    onChange={e => setEditVenue(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <label className="text-sm font-medium">Institution Logo</label>
                                  <div className="mt-2 flex items-center gap-3">
                                    <img
                                      src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}${editLogoUrl || "/favicon.ico"}`}
                                      alt="Institution logo"
                                      className="h-16 w-16 rounded border object-contain bg-white"
                                    />
                                    <div className="flex flex-col gap-2">
                                      <input
                                        id={`edit-logo-input-${event.id}`}
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
                                        className="hidden"
                                        onChange={e => {
                                          const file = e.target.files?.[0];
                                          if (file) handleLogoUpload(event.id, file);
                                          e.target.value = "";
                                        }}
                                      />
                                      <div className="flex gap-2">
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          disabled={logoUploading}
                                          onClick={() => document.getElementById(`edit-logo-input-${event.id}`)?.click()}
                                        >
                                          {logoUploading ? "Uploading..." : "Upload Logo"}
                                        </Button>
                                        {editLogoUrl && (
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={logoUploading}
                                            onClick={() => handleLogoRemove(event.id)}
                                          >
                                            Remove
                                          </Button>
                                        )}
                                      </div>
                                      <span className="text-xs text-muted-foreground">
                                        PNG, JPG, WEBP or SVG, up to 2 MB. Used on printed results.
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center space-x-2">
                                  <Switch
                                    id={`edit-has-two-phases-${event.id}`}
                                    checked={editHasTwoPhases}
                                    onCheckedChange={setEditHasTwoPhases}
                                  />
                                  <label htmlFor={`edit-has-two-phases-${event.id}`} className="text-sm font-medium">
                                    Contest has more than one phase
                                  </label>
                                </div>
                                <PhaseEditor
                                  value={editPhases}
                                  onChange={setEditPhases}
                                  lockedPhaseIds={editLockedPhases}
                                />
                                {editHasTwoPhases && (
                                  <div>
                                    <Input
                                      type="number"
                                      placeholder="Number of finalists advancing to final phase"
                                      value={editFinalistsCount}
                                      onChange={e => setEditFinalistsCount(e.target.value)}
                                      min="1"
                                      max="20"
                                    />
                                  </div>
                                )}
                                {editHasTwoPhases && (
                                  <div>
                                    <label htmlFor={`edit-tie-breaking-strategy-${event.id}`} className="text-sm font-medium">
                                      Tie-breaking Strategy for Finalists Selection
                                    </label>
                                    <Select value={editTieBreakingStrategy} onValueChange={setEditTieBreakingStrategy}>
                                      <SelectTrigger>
                                        <SelectValue placeholder="Select tie-breaking strategy" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="INCLUDE_TIES">Include Ties (Allow more finalists if tied)</SelectItem>
                                        <SelectItem value="TOTAL_SCORE">Use Total Score as Tiebreaker</SelectItem>
                                        <SelectItem value="CONTESTANT_NUMBER">Use Contestant Number as Tiebreaker</SelectItem>
                                        <SelectItem value="MANUAL_SELECTION">Manual Selection Required</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                                <div>
                                  <label htmlFor={`edit-event-type-${event.id}`} className="text-sm font-medium">Event Category</label>
                                  <Select value={editEventType} onValueChange={setEditEventType}>
                                    <SelectTrigger id={`edit-event-type-${event.id}`}>
                                      <SelectValue placeholder="Select event category" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="PAGEANT">Pageant (with gender and grade/section)</SelectItem>
                                      <SelectItem value="GENERAL">General (drum and lyre, choral, etc.)</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                {editEventType === "PAGEANT" && (
                                  <div className="flex items-center space-x-2">
                                    <Switch
                                      id={`edit-separate-genders-${event.id}`}
                                      checked={editSeparateGenders}
                                      onCheckedChange={setEditSeparateGenders}
                                    />
                                    <label htmlFor={`edit-separate-genders-${event.id}`} className="text-sm font-medium">
                                      Separate judging by gender (Male/Female/Mix)
                                    </label>
                                  </div>
                                )}
                                {editEventType === "PAGEANT" && editSeparateGenders && (
                                  <div className="space-y-1">
                                    <label htmlFor={`edit-gender-order-${event.id}`} className="text-sm font-medium">
                                      Order of the gender groups on the judges&apos; sheet
                                    </label>
                                    <GenderOrderSelect
                                      id={`edit-gender-order-${event.id}`}
                                      value={editGenderOrder}
                                      onChange={setEditGenderOrder}
                                    />
                                    <p className="text-xs text-muted-foreground">
                                      The first group picked appears at the top of the live scoring sheet.
                                    </p>
                                  </div>
                                )}
                                <div>
                                  <Input
                                    type="date"
                                    value={editEventDate}
                                    onChange={e => setEditEventDate(e.target.value)}
                                    required
                                  />
                                </div>
                                <div className="space-y-2 rounded-md border p-3">
                                  <div className="text-sm font-semibold">Over-time deduction</div>
                                  <div className="text-xs text-muted-foreground">
                                    Applied to every contestant of this event when the final ranking is computed.
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="text-xs font-medium" htmlFor={`edit-time-limit-${event.id}`}>Time limit (minutes)</label>
                                      <Input
                                        id={`edit-time-limit-${event.id}`}
                                        type="number"
                                        step="0.5"
                                        min="0.5"
                                        value={editTimeLimitMinutes}
                                        onChange={e => setEditTimeLimitMinutes(e.target.value)}
                                      />
                                    </div>
                                    <div>
                                      <label className="text-xs font-medium" htmlFor={`edit-penalty-block-${event.id}`}>Block size (seconds)</label>
                                      <Input
                                        id={`edit-penalty-block-${event.id}`}
                                        type="number"
                                        min="1"
                                        value={editPenaltyBlockSeconds}
                                        onChange={e => setEditPenaltyBlockSeconds(e.target.value)}
                                      />
                                    </div>
                                  </div>
                                  <div>
                                    <label className="text-xs font-medium" htmlFor={`edit-penalty-points-${event.id}`}>Points per block</label>
                                    <Input
                                      id={`edit-penalty-points-${event.id}`}
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      value={editPenaltyPointsPerBlock}
                                      onChange={e => setEditPenaltyPointsPerBlock(e.target.value)}
                                    />
                                  </div>
                                  <div className="flex items-center space-x-2">
                                    <Switch
                                      id={`edit-penalty-round-up-${event.id}`}
                                      checked={editPenaltyRoundUp}
                                      onCheckedChange={setEditPenaltyRoundUp}
                                    />
                                    <label htmlFor={`edit-penalty-round-up-${event.id}`} className="text-xs font-medium">
                                      Count a started block (off = only completed blocks count)
                                    </label>
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {describeOvertimeRule({
                                      timeLimitSeconds: Number(editTimeLimitMinutes) * 60,
                                      penaltyBlockSeconds: Number(editPenaltyBlockSeconds),
                                      penaltyPointsPerBlock: Number(editPenaltyPointsPerBlock),
                                      penaltyRoundUp: editPenaltyRoundUp
                                    })}
                                  </div>
                                </div>
                                {editFormError && <div className="text-destructive text-sm">{editFormError}</div>}
                                <div className="flex gap-2 justify-end">
                                  <DialogClose asChild>
                                    <Button type="button" variant="outline">Cancel</Button>
                                  </DialogClose>
                                  <Button type="submit">Save Changes</Button>
                                </div>
                              </form>
                            </DialogContent>
                          </Dialog>
                        )}
                        {/* Delete Confirmation Dialog - only open for selected event */}
                        {deleteDialogOpen && eventToDelete?.id === event.id && (
                          <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                            <AlertDialogContent className="max-w-md w-full">
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Event</AlertDialogTitle>
                              </AlertDialogHeader>
                              <div className="mb-2">
                                Are you sure you want to delete the event <span className="font-semibold">{eventToDelete?.name}</span>?<br />
                                <span className="text-destructive font-semibold">This will also permanently delete all contestants, judges, criteria, and scores for this event. This action cannot be undone.</span>
                              </div>
                              <div className="mb-2">
                                Please type <span className="font-mono font-semibold">{eventToDelete?.name}</span> to confirm:
                              </div>
                              <Input
                                value={deleteConfirmInput}
                                onChange={e => setDeleteConfirmInput(e.target.value)}
                                placeholder="Type event name to confirm"
                                autoFocus
                                className="mb-2"
                                disabled={!eventToDelete}
                              />
                              {deleteError && <div className="text-destructive text-sm mb-2">{deleteError}</div>}
                              <div className="flex gap-2 justify-end mt-2">
                                <AlertDialogCancel asChild>
                                  <Button type="button" variant="outline" onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
                                </AlertDialogCancel>
                                <AlertDialogAction asChild>
                                  <Button
                                    type="button"
                                    variant="destructive"
                                    onClick={handleConfirmDelete}
                                    disabled={!eventToDelete || deleteConfirmInput !== eventToDelete?.name}
                                  >
                                    Delete
                                  </Button>
                                </AlertDialogAction>
                              </div>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}
                      </CardHeader>
                    </Card>
                  ))
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <Toaster />
    </div>
  );
}