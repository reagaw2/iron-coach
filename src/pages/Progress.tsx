import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import StrengthTab from "@/components/progress/StrengthTab";
import BodyTab from "@/components/progress/BodyTab";
import MusclesTab from "@/components/progress/MusclesTab";
import AccountabilityTab from "@/components/progress/AccountabilityTab";

const TRIGGER = "rounded-full px-4 py-2 font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground";

export default function Progress() {
  return (
    <div className="animate-fade-up space-y-5">
      <h1 className="text-5xl font-extrabold uppercase leading-none">Progress</h1>
      <Tabs defaultValue="strength" className="space-y-4">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-full bg-secondary p-1">
          <TabsTrigger value="strength" className={TRIGGER}>Strength</TabsTrigger>
          <TabsTrigger value="muscles" className={TRIGGER}>Muscles</TabsTrigger>
          <TabsTrigger value="body" className={TRIGGER}>Body</TabsTrigger>
          <TabsTrigger value="accountability" className={TRIGGER}>Accountability</TabsTrigger>
        </TabsList>
        <TabsContent value="strength"><StrengthTab /></TabsContent>
        <TabsContent value="muscles"><MusclesTab /></TabsContent>
        <TabsContent value="body"><BodyTab /></TabsContent>
        <TabsContent value="accountability"><AccountabilityTab /></TabsContent>
      </Tabs>
    </div>
  );
}
