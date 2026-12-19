import { Tabs } from "expo-router/js-tabs";
import { ChartColumn, ClipboardList, House, Package, UserRound } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { colors, fontFamily, shadow } from "@/theme";

/** Bottom tabs (Phase-1 plan): Home · Exams · Results · Packages · Profile. */
export default function TabsLayout() {
  const { t, i18n } = useTranslation();
  const family = fontFamily[i18n.language === "bn" ? "bengali" : "latin"].medium;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand700,
        tabBarInactiveTintColor: colors.inkSubtle,
        tabBarLabelStyle: { fontFamily: family, fontSize: 12 },
        // A soft lift instead of a hairline: the bar reads as sitting above the page.
        tabBarStyle: { backgroundColor: colors.surface, borderTopWidth: 0, minHeight: 64, paddingTop: 4, ...shadow.bar },
      }}
    >
      <Tabs.Screen name="home" options={{ title: t("tabs.home"), tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }} />
      <Tabs.Screen name="exams" options={{ title: t("tabs.exams"), tabBarIcon: ({ color, size }) => <ClipboardList color={color} size={size} /> }} />
      <Tabs.Screen name="results" options={{ title: t("tabs.results"), tabBarIcon: ({ color, size }) => <ChartColumn color={color} size={size} /> }} />
      <Tabs.Screen name="packages" options={{ title: t("tabs.packages"), tabBarIcon: ({ color, size }) => <Package color={color} size={size} /> }} />
      <Tabs.Screen name="profile" options={{ title: t("tabs.profile"), tabBarIcon: ({ color, size }) => <UserRound color={color} size={size} /> }} />
    </Tabs>
  );
}
