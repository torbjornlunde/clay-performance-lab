"use client";
import type { DataOrigin } from "@/lib/results/provenance";
export function SessionDataUse({value,onChange}:{value:DataOrigin;onChange:(value:DataOrigin)=>void}) {
  return <details className="detailAccordion"><summary>Data use</summary><label htmlFor="session-data-origin">Record type</label><select id="session-data-origin" value={value} onChange={event=>onChange(event.target.value as DataOrigin)}><option value="actual">My shooting data</option><option value="test">Test — exclude from statistics</option><option value="demo">Demo — exclude from statistics</option></select><p className="small muted">Test and demo records stay in your history and export. You can change this later.</p></details>;
}
