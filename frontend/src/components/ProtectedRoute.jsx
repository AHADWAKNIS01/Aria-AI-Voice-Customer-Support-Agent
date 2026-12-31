import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';

export default function ProtectedRoute({
  isReady = true,
  isAllowed = false,
  redirectTo = '/admin/login',
  onRedirect,
  children
}) {
  useEffect(() => {
    if (isReady && !isAllowed) {
      onRedirect?.(redirectTo);
    }
  }, [isReady, isAllowed, redirectTo, onRedirect]);

  if (!isReady) {
    return (
      <div className="min-h-screen w-full bg-[#08090C] text-[#D1D5DB] flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-[13px]">
          <Loader2 className="w-4 h-4 animate-spin text-[#C084FC]" />
          <span>Verifying session...</span>
        </div>
      </div>
    );
  }

  if (!isAllowed) return null;

  return children;
}
