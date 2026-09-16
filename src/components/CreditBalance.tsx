"use client";

import React from 'react';
import { useCredits } from '@/hooks/useCredits';
import { useAuth } from '@/context/AuthContext';

export function CreditBalance() {
  const { user } = useAuth();
  const { credits, isLoading, error } = useCredits();

  if (!user) return null;

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-gray-100 dark:bg-zinc-800 animate-pulse border border-gray-200 dark:border-zinc-700">
        <div className="w-4 h-4 rounded-full bg-gray-200 dark:bg-zinc-700"></div>
        <div className="w-8 h-4 rounded bg-gray-200 dark:bg-zinc-700"></div>
      </div>
    );
  }

  if (error || credits === null) {
    return (
      <div 
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 text-xs font-semibold text-red-600 dark:text-red-400"
        title="Balance unavailable"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        Unavailable
      </div>
    );
  }

  return (
    <div 
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-50 dark:bg-brand-900/20 border border-brand-200 dark:border-brand-800/40 shadow-sm transition-transform hover:scale-105"
      title="Available Credits"
    >
      <svg className="h-4 w-4 text-brand-600 dark:text-brand-400" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
        {/* Using a coin/token metaphor icon */}
        <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 7v10M9 10h6M9 14h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <span className="text-sm font-bold text-brand-700 dark:text-brand-300">
        {credits.toLocaleString()}
      </span>
    </div>
  );
}
