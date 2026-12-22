import type { Metadata } from "next";
import SectionHeader from "@/components/ui/SectionHeader";
import WorkTabs from "@/components/work/WorkTabs";
import WorkGrid from "@/components/work/WorkGrid";
import { getProjects } from "@/lib/data/projects";

export const metadata: Metadata = {
  title: "Work",
  description: "Character art, card illustration and brand work for clients worldwide.",
};

export default async function WorkPage() {
  const projects = await getProjects();

  return (
    <div className="container-page pb-[var(--space-section)] pt-14 sm:pt-20">
      <WorkTabs active="projects" />
      <SectionHeader
        index={1}
        as="h1"
        eyebrow="Selected Work"
        title="Everything I've shipped"
        description="Character art, card illustration and brand work for clients worldwide."
        action={
          <p className="mono-meta">
            {projects.length} {projects.length === 1 ? "project" : "projects"}
          </p>
        }
      />
      <WorkGrid projects={projects} />
    </div>
  );
}
