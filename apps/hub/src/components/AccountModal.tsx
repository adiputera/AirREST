import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Pencil,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiChangePassword, apiUpdateProfile } from '../lib/api';
import { useHubStore } from '../store/useHubStore';
import { SystemRole } from '../types';

export type AccountModalTab = 'profile' | 'password';

export interface AccountModalProps {
  isOpen: boolean;
  initialTab?: AccountModalTab;
  onClose: () => void;
}

const ROLE_BADGE_CLASS: Record<SystemRole, string> = {
  superadmin: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
  access_manager: 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20',
  auditor: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
  admin: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
  user: 'bg-zinc-800 text-zinc-300 border border-zinc-700/60',
};

function formatRoleLabel(role?: SystemRole): string {
  if (role === 'access_manager') return 'access manager';
  return role || 'user';
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  initialTab = 'profile',
  onClose,
}) => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const user = useHubStore((state) => state.user);
  const updateUser = useHubStore((state) => state.updateUser);
  const applyAuthSession = useHubStore((state) => state.applyAuthSession);

  const [activeTab, setActiveTab] = useState<AccountModalTab>(initialTab);
  const [name, setName] = useState(user?.name || '');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const isBusy = isSavingProfile || isChangingPassword;

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setName(user?.name || '');
    setProfileError(null);
    setIsSavingProfile(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError(null);
    setPasswordSuccess(null);
    setIsChangingPassword(false);
  }, [isOpen, initialTab, user?.name]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen || !user) return null;

  const handleTabChange = (tab: AccountModalTab) => {
    if (isBusy) return;
    setActiveTab(tab);
    setProfileError(null);
    setPasswordError(null);
    setPasswordSuccess(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setProfileError('Display name is required.');
      return;
    }
    if (Array.from(trimmed).length > 100) {
      setProfileError('Display name must be 100 characters or fewer.');
      return;
    }
    if (!token) {
      setProfileError('Not authenticated. Please sign in again.');
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await apiUpdateProfile(
        apiUrl,
        token,
        trimmed,
        user.avatar_url ?? null,
        refreshToken || undefined,
      );
      updateUser(updated);
      onClose();
    } catch (err: any) {
      setProfileError(err?.message || 'Failed to update profile.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      setPasswordError('New password must be 72 bytes or fewer.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordError('New password must be different from current password.');
      return;
    }
    if (!token) {
      setPasswordError('Not authenticated. Please sign in again.');
      return;
    }

    setIsChangingPassword(true);
    try {
      const session = await apiChangePassword(
        apiUrl,
        token,
        currentPassword,
        newPassword,
        refreshToken || undefined,
      );
      applyAuthSession(session.user, session.token, session.refresh_token, session.expires_at);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setPasswordSuccess('Password updated. All other active sessions have been signed out.');
    } catch (err: any) {
      const msg = err?.message || 'Failed to update password.';
      if (err?.code === 'INVALID_CURRENT_PASSWORD' || msg.toLowerCase().includes('current password')) {
        setPasswordError('The current password you entered is incorrect.');
      } else {
        setPasswordError(msg);
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label="Account Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
            <UserIcon className="h-5 w-5 text-sky-400" />
            <span>Account Settings</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close Account Settings"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white transition disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Signed-in user summary */}
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-xs">
          <div className="min-w-0">
            <div className="font-semibold text-zinc-200 text-sm truncate">{user.name}</div>
            <div className="text-zinc-400 text-[11px] truncate">{user.email}</div>
          </div>
          <span
            className={`inline-flex shrink-0 items-center whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              ROLE_BADGE_CLASS[user.role] || ROLE_BADGE_CLASS.user
            }`}
          >
            {formatRoleLabel(user.role)}
          </span>
        </div>

        {/* Section Tabs */}
        <div className="mb-4 flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/60 p-1 text-xs font-semibold">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleTabChange('profile')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
              activeTab === 'profile'
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Pencil className="h-3.5 w-3.5 text-sky-400" />
            <span>Profile</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleTabChange('password')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
              activeTab === 'password'
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 text-amber-400" />
            <span>Password</span>
          </button>
        </div>

        {activeTab === 'profile' && (
          <>
            {profileError && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="email"
                    value={user.email}
                    disabled
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900/50 pl-9 pr-9 py-2 text-xs text-zinc-500 cursor-not-allowed"
                  />
                  <Lock className="absolute right-3 top-2.5 h-3.5 w-3.5 text-zinc-600" />
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">Email address cannot be changed.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  disabled={isSavingProfile}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter display name"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none disabled:opacity-50"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isBusy}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-white transition disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile || !name.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isSavingProfile ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </>
        )}

        {activeTab === 'password' && (
          <>
            {passwordError && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{passwordError}</span>
              </div>
            )}

            {passwordSuccess && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Current Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type={showCurrentPassword ? 'text' : 'password'}
                    required
                    disabled={isChangingPassword}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-10 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                    title={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                    aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  >
                    {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">New Password</label>
                <div className="relative">
                  <KeyRound className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={72}
                    disabled={isChangingPassword}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-10 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                    title={showNewPassword ? 'Hide new password' : 'Show new password'}
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">
                  8–72 characters. Changing your password signs out other devices.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Confirm New Password</label>
                <div className="relative">
                  <KeyRound className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={72}
                    disabled={isChangingPassword}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-10 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                    title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isBusy}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-white transition disabled:opacity-50"
                >
                  {passwordSuccess ? 'Done' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={
                    isChangingPassword ||
                    !currentPassword ||
                    newPassword.length < 8 ||
                    confirmPassword.length < 8
                  }
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md shadow-amber-500/20 disabled:opacity-50"
                >
                  {isChangingPassword ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Updating...</span>
                    </>
                  ) : (
                    <span>Update Password</span>
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
