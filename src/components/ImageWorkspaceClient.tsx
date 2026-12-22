"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useCredits } from '@/hooks/useCredits';

interface ImageWorkspaceClientProps {
  isGenerationAvailable: boolean;
}

export default function ImageWorkspaceClient({
  isGenerationAvailable,
}: ImageWorkspaceClientProps) {
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assetUrl, setAssetUrl] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const { credits, isLoading: isLoadingCredits } = useCredits();

  const [history, setHistory] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  const fetchHistory = async () => {
    try {
      const res = await fetch('/api/workflows');
      if (res.ok) {
        const data = await res.json();
        setHistory(data.data || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // Generate a new idempotency key on mount or after a successful generation/prompt change
  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());
    fetchHistory();

    const handleRefresh = () => fetchHistory();
    window.addEventListener('credits_updated', handleRefresh);
    return () => window.removeEventListener('credits_updated', handleRefresh);
  }, []);

  // When the user edits the prompt, we assume it's a new request intent
  const handlePromptChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setPrompt(e.target.value);
    if (error) setError(null);

    // Only refresh key if we previously generated something (so we don't spam UUIDs on every keystroke)
    if (assetUrl) {
      setAssetUrl(null);
      setIdempotencyKey(crypto.randomUUID());
    }
  };

  const handleGenerate = async () => {
    if (!isGenerationAvailable) {
      setError("Image generation is temporarily unavailable.");
      return;
    }

    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      setError("Please enter a prompt describing the image you want to generate.");
      return;
    }
    if (trimmedPrompt.length > 1000) {
      setError("Prompt is too long. Please keep it under 1000 characters.");
      return;
    }

    setIsGenerating(true);
    setError(null);

    try {
      const response = await fetch('/api/workflows/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmedPrompt,
          idempotencyKey
        })
      });

      const data = await response.json();

      if (!response.ok) {
        // Handle mapped safe errors
        let errorMessage = data.error || "An unexpected error occurred.";
        if (response.status === 401) {
          errorMessage = "Your session has expired. Please log in again.";
        } else if (response.status === 402) {
          errorMessage = "Insufficient credits. Please top up your account to generate images.";
        }
        throw new Error(errorMessage);
      }

      if (data.success && data.data?.assetUrl) {
        setAssetUrl(data.data.assetUrl);
        // Refresh idempotency key for the next intentional generation
        setIdempotencyKey(crypto.randomUUID());
      } else {
        throw new Error("Failed to retrieve the generated image.");
      }

    } catch (err: any) {
      setError(err.message || "Failed to connect to the generation service.");
      // Do NOT refresh idempotency key here.
      // If they click Generate again without changing the prompt, it should safely retry the exact same logical request.
    } finally {
      setIsGenerating(false);
      window.dispatchEvent(new Event('credits_updated'));
    }
  };

  const handleDownload = async () => {
    if (!assetUrl) return;
    try {
      const response = await fetch(assetUrl);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.style.display = 'none';
      a.href = url;
      a.download = `generation-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err) {
      console.error("Download failed:", err);
      setError("Failed to download the image. Please try again.");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-gray-50 dark:bg-zinc-950 p-6 md:p-12">
      <div className="max-w-6xl w-full mx-auto animate-in fade-in duration-300">

        {/* Navigation Breadcrumb */}
        <nav className="mb-8 flex items-center text-sm font-medium text-gray-500 dark:text-gray-400">
          <Link href="/discover" className="hover:text-brand-600 transition-colors">
            Discover
          </Link>
          <svg className="mx-2 h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          <span className="text-gray-900 dark:text-gray-100 font-semibold">Image Workspace</span>
        </nav>

        {/* Header */}
        <header className="mb-10">
          <h1 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white mb-3">
            Image Generation Workspace
          </h1>
          <p className="text-lg text-gray-600 dark:text-gray-400 max-w-2xl">
            Describe what you want to see, and our AI will bring it to life in seconds.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

          {/* Left Column: Input */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            {!isGenerationAvailable && (
              <div
                role="status"
                className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/30 rounded-xl p-4 flex items-start gap-3"
              >
                <svg className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span className="text-sm font-medium text-amber-800 dark:text-amber-200">
                  Image generation is temporarily unavailable.
                </span>
              </div>
            )}

            <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-gray-200 dark:border-zinc-800 p-6">
              <label htmlFor="prompt-input" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                Prompt
              </label>
              <textarea
                id="prompt-input"
                value={prompt}
                onChange={handlePromptChange}
                placeholder="A minimal illustration of a mountain landscape at sunrise..."
                disabled={isGenerating || !isGenerationAvailable}
                className="w-full h-40 rounded-xl border border-gray-300 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-4 py-3 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all resize-none disabled:opacity-50"
              />

              <div className="mt-6 flex flex-col gap-3">
                <div className="flex items-center justify-between text-sm px-1">
                  <span className="text-gray-600 dark:text-gray-400 font-medium">Cost: <span className="font-semibold text-gray-900 dark:text-gray-200">1 Credit</span></span>
                  <span className="text-gray-600 dark:text-gray-400 font-medium">
                    Available: {isLoadingCredits ? (
                      <span className="inline-block w-8 h-4 bg-gray-200 dark:bg-zinc-700 rounded animate-pulse align-middle ml-1"></span>
                    ) : (
                      <span className="font-semibold text-gray-900 dark:text-gray-200 ml-1">{credits !== null ? credits : '-'}</span>
                    )}
                  </span>
                </div>
                <button
                  onClick={handleGenerate}
                  disabled={isGenerating || !isGenerationAvailable || !prompt.trim()}
                  className="w-full rounded-xl bg-brand-600 px-6 py-4 text-base font-semibold text-white transition-all hover:bg-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:bg-gray-300 disabled:text-gray-500 dark:disabled:bg-zinc-800 flex justify-center items-center gap-2 shadow-sm"
                >
                  {isGenerating ? (
                    <>
                      <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      Generating...
                    </>
                  ) : (
                    <>
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                      </svg>
                      Generate Image
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Error Banner */}
            {error && (
              <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 rounded-xl p-4 flex items-start gap-3 animate-in fade-in">
                <svg className="h-5 w-5 text-red-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span className="text-sm text-red-800 dark:text-red-200">{error}</span>
              </div>
            )}
          </div>

          {/* Right Column: Result */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="w-full aspect-square bg-gray-100 dark:bg-zinc-800/50 rounded-2xl border-2 border-dashed border-gray-300 dark:border-zinc-700 flex flex-col items-center justify-center overflow-hidden relative shadow-inner">

              {isGenerating && !assetUrl && (
                <div className="flex flex-col items-center justify-center gap-4 text-brand-600 dark:text-brand-400 absolute inset-0 bg-gray-50/80 dark:bg-zinc-900/80 backdrop-blur-sm z-10">
                  <div className="relative w-16 h-16">
                    <div className="absolute inset-0 border-4 border-brand-200 dark:border-brand-900 rounded-full"></div>
                    <div className="absolute inset-0 border-4 border-brand-600 dark:border-brand-500 rounded-full border-t-transparent animate-spin"></div>
                  </div>
                  <p className="font-semibold animate-pulse">Orchestrating workflow...</p>
                </div>
              )}

              {!isGenerating && !assetUrl && (
                <div className="flex flex-col items-center text-gray-400 dark:text-gray-500 p-6 text-center">
                  <svg className="h-16 w-16 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <p className="font-medium text-lg">No image generated yet</p>
                  <p className="text-sm mt-1 max-w-sm">Your generated result will appear here.</p>
                </div>
              )}

              {assetUrl && (
                <div className="relative w-full h-full animate-in zoom-in-95 duration-500">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={assetUrl}
                    alt="Generated output"
                    className="object-cover w-full h-full"
                  />
                  {isGenerating && (
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-10">
                      <svg className="animate-spin h-10 w-10 text-white" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Actions */}
            {assetUrl && !isGenerating && (
              <div className="mt-6 flex justify-end animate-in fade-in">
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 rounded-xl bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 px-6 py-3 text-sm font-semibold text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-zinc-700 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  Download Image
                </button>
              </div>
            )}
          </div>

        </div>

        {/* History Section */}
        <div className="mt-16 border-t border-gray-200 dark:border-zinc-800 pt-10">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">Recent Generations</h2>

          {isLoadingHistory ? (
            <div className="flex items-center gap-2 text-gray-500">
               <span className="animate-pulse">Loading history...</span>
            </div>
          ) : history.length === 0 ? (
            <div className="text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-zinc-800/50 rounded-xl p-6 text-center border border-dashed border-gray-300 dark:border-zinc-700">
              No generations yet.
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {history.map(run => (
                <div
                  key={run.id}
                  className={`relative aspect-square rounded-xl overflow-hidden border-2 cursor-pointer transition-all hover:scale-[1.02] shadow-sm ${assetUrl === run.assetUrl ? 'border-brand-500 ring-4 ring-brand-500/20' : 'border-gray-200 dark:border-zinc-700 hover:border-brand-300 dark:hover:border-brand-700'}`}
                  onClick={() => {
                    if (run.assetUrl && run.status === 'SUCCESS') {
                      setAssetUrl(run.assetUrl);
                      setPrompt(run.prompt);
                      setIdempotencyKey(crypto.randomUUID()); // Reset idempotency so if they hit generate again, it works
                      setError(null);
                    } else if (run.status === 'FAILED') {
                      setError(`This previous generation failed: ${run.errorDetails || "Unknown error"}`);
                    }
                  }}
                >
                  {run.status === 'SUCCESS' && run.assetUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={run.assetUrl}
                      alt={run.prompt}
                      className="object-cover w-full h-full bg-gray-100 dark:bg-zinc-800"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        if (target.parentElement) {
                          target.parentElement.innerHTML = '<div class="flex items-center justify-center w-full h-full bg-gray-200 dark:bg-zinc-800 text-gray-400 text-sm p-4 text-center">Image missing or expired</div>';
                        }
                      }}
                    />
                  ) : run.status === 'FAILED' ? (
                     <div className="flex flex-col items-center justify-center w-full h-full bg-red-50 dark:bg-red-900/10 text-red-500 p-2 text-center text-xs">
                       <svg className="w-8 h-8 mb-2 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                       <span className="font-semibold">Failed</span>
                     </div>
                  ) : (
                     <div className="flex items-center justify-center w-full h-full bg-gray-100 dark:bg-zinc-800 text-gray-400">
                       <span className="animate-pulse font-medium">Pending...</span>
                     </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-4 pt-12">
                     <p className="text-white text-sm font-medium truncate" title={run.prompt}>{run.prompt}</p>
                     <p className="text-gray-300 text-xs mt-1">
                       {new Date(run.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                     </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
