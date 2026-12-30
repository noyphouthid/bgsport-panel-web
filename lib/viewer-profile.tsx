"use client";

import { createContext, useContext } from "react";
import type { AppRole } from "@/lib/access-control";
import type { UserPermissionSettings } from "@/lib/user-permissions";

export const ViewerProfileContext = createContext<{ id: string; role: AppRole; permission_settings?: UserPermissionSettings | null } | null>(null);
export const useViewerProfile = () => useContext(ViewerProfileContext);
