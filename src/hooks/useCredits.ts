"use client";

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';

interface UseCreditsResult {
  credits: number | null;
  isLoading: boolean;
  error: string | null;
  refreshCredits: () => Promise<void>;
}

export function useCredits(): UseCreditsResult {
  const { user } = useAuth();
  const [credits, setCredits] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCredits = useCallback(async () => {
    if (!user) {
      setCredits(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/credits');
      if (!response.ok) {
        throw new Error('Failed to fetch credits');
      }
      const data = await response.json();
      if (data.success && typeof data.data?.credits === 'number') {
        setCredits(data.data.credits);
      } else {
        throw new Error('Invalid response structure');
      }
    } catch (err) {
      console.error(err);
      setError('Unavailable');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // Initial fetch when user changes
  useEffect(() => {
    fetchCredits();
  }, [fetchCredits]);

  // Listen for cross-component refresh events
  useEffect(() => {
    const handleRefresh = () => {
      fetchCredits();
    };

    window.addEventListener('credits_updated', handleRefresh);
    return () => {
      window.removeEventListener('credits_updated', handleRefresh);
    };
  }, [fetchCredits]);

  return { credits, isLoading, error, refreshCredits: fetchCredits };
}
