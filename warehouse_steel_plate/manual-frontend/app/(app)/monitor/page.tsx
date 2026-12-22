'use client';
import React, { Suspense } from 'react';
import MonitorContent from './components/MonitorContent';
import LoadingComponent from '@/components/ui/LoadingComponent';

export default function MonitorPage() {
    return (
        <Suspense fallback={<div className="flex items-center justify-center min-h-full w-full"><LoadingComponent /></div>}>
            <MonitorContent />
        </Suspense>
    );
}
