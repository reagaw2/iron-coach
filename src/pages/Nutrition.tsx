import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import NutritionTab from "@/components/nutrition/NutritionTab";
import RecoveryTab from "@/components/nutrition/RecoveryTab";

const TRIGGER = "flex-1 rounded-full px-4 py-2 font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground";

export default function Nutrition() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "recovery" ? "recovery" : "food";
  return (
    <div className="animate-fade-up space-y-5">
      <h1 className="text-5xl font-extrabold uppercase leading-none">Nutrition</h1>
      <Tabs value={tab} onValueChange={(v) => setParams(v === "recovery" ? { tab: "recovery" } : {})} className="space-y-4">
        <TabsList className="flex h-auto w-full rounded-full bg-secondary p-1">
          <TabsTrigger value="food" className={TRIGGER}>Food & water</TabsTrigger>
          <TabsTrigger value="recovery" className={TRIGGER}>Recovery</TabsTrigger>
        </TabsList>
        <TabsContent value="food"><NutritionTab /></TabsContent>
        <TabsContent value="recovery"><RecoveryTab /></TabsContent>
      </Tabs>
    </div>
  );
}
