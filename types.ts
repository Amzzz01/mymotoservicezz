export interface MaintenanceRecord {
  id: string;
  date: string; // ISO date string e.g., "2023-10-27"
  description: string;
  kilometers: number;
  motorcycleName: string;
  motorcycleType: string;
  // Cost tracking
  partsCost?: number;
  laborCost?: number;
  // Photos and notes
  photos?: string[]; // Array of base64 or URLs
  notes?: string;
  vehicleId: string; // Link to specific vehicle
  // Receipt scan extras (optional, older records won't have them)
  shopName?: string;
  items?: ReceiptItem[];
}

export type ReceiptItemType = 'part' | 'labour' | 'other';

export interface ReceiptItem {
  name: string;
  type: ReceiptItemType;
  qty: number;
  amount: number; // Line total after discount (RM)
}

/** Normalised result returned by /api/scan-receipt (both Gemini and fallback paths). */
export interface ReceiptScanResult {
  source: 'gemini' | 'fallback';
  date: string | null; // YYYY-MM-DD
  shopName: string | null;
  plate: string | null;
  mileage: number | null;
  items: ReceiptItem[];
  partsTotal: number;
  labourTotal: number;
  grandTotal: number | null;
  confidence: {
    date: number;
    total: number;
    mileage: number;
    items: number;
  };
}

export interface Vehicle {
  id: string;
  userId: string;
  name: string; // e.g., "Nightster"
  type: string; // e.g., "Harley-Davidson Sportster"
  year?: number;
  model?: string;
  currentOdometer: number;
  purchaseDate?: string;
  purchaseOdometer?: number;
  isActive: boolean; // For switching between vehicles
  createdAt: string;
  // New fields
  registrationNumber?: string; // Vehicle registration/plate number
  tyrePressureFront?: number; // Front tyre pressure in PSI
  tyrePressureRear?: number; // Rear tyre pressure in PSI
  roadTaxExpiry?: string; // Road tax expiry date (ISO format)
  roadTaxPushedOn?: string; // Date the daily road tax push last went out (set by Cloud Function)
  customIcon?: string; // Custom icon/image URL or emoji
  iconType?: 'emoji' | 'image'; // Type of custom icon
}

export interface Reminder {
  id: string;
  vehicleId: string;
  userId: string;
  title: string;
  description?: string;
  // Time-based reminder
  dueDate?: string; // ISO date string
  repeatInterval?: 'monthly' | 'quarterly' | 'biannually' | 'yearly' | 'custom';
  customIntervalDays?: number;
  // Mileage-based reminder
  dueMileage?: number;
  mileageInterval?: number; // e.g., every 5000 km
  // Status
  isActive: boolean;
  lastTriggered?: string;
  dismissed?: boolean;
  createdAt: string;
}

export interface MaintenanceScheduleItem {
  id: string;
  vehicleId: string;
  serviceType: string; // e.g., "Oil Change", "Brake Inspection"
  description: string;
  recommendedMileage: number;
  recommendedInterval: number; // in km
  isCompleted: boolean;
  lastCompletedDate?: string;
  lastCompletedMileage?: number;
  priority: 'low' | 'medium' | 'high';
}

export interface VehicleModelTemplate {
  make: string;
  model: string;
  scheduleItems: Omit<MaintenanceScheduleItem, 'id' | 'vehicleId' | 'isCompleted' | 'lastCompletedDate' | 'lastCompletedMileage'>[];
}

export interface User {
  username: string;
  password: string;
}

export interface CostSummary {
  totalParts: number;
  totalLabor: number;
  totalCost: number;
  recordCount: number;
  averageCostPerService: number;
}

// Mindee Receipt OCR Types

export interface MindeeReceiptData {
  date?: {
    value: string;
    confidence: number;
  };
  time?: {
    value: string;
    confidence: number;
  };
  total_amount?: {
    value: number;
    confidence: number;
  };
  total_net?: {
    value: number;
    confidence: number;
  };
  total_tax?: {
    value: number;
    confidence: number;
  };
  supplier_name?: {
    value: string;
    confidence: number;
  };
  supplier_address?: {
    value: string;
    confidence: number;
  };
  category?: {
    value: string;
    confidence: number;
  };
  subcategory?: {
    value: string;
    confidence: number;
  };
  currency?: string;
  line_items?: Array<{
    description: string;
    quantity?: number;
    unit_price?: number;
    total_amount?: number;
  }>;
  taxes?: Array<{
    code: string;
    rate?: number;
    amount?: number;
    base?: number;
  }>;
}

export interface MindeeApiResponse {
  document: {
    id: string;
    inference: {
      prediction: MindeeReceiptData;
      processing_time: number;
    };
  };
}

export interface ReceiptScanQuota {
  month: string; // Format: "YYYY-MM"
  scansUsed: number;
  limit: number;
  lastReset: Date;
  lastUpdated: Date;
}

export interface ParsedReceiptData {
  date: string;
  serviceDescription: string;
  partsCost: number;
  laborCost: number;
  totalCost: number;
  supplierName?: string;
  notes?: string;
  // Receipt auto-fill v2
  source?: 'gemini' | 'fallback';
  plate?: string | null;
  mileage?: number | null;
  items?: ReceiptItem[];
  grandTotal?: number | null;
  /** Compressed receipt photo as a data URL (attached to the record). */
  photoDataUrl?: string;
  confidence: {
    date: number;
    amount: number;
    overall: number;
    mileage?: number;
    items?: number;
  };
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  type: 'feature' | 'update' | 'maintenance' | 'info';
  version?: string;
  date: string; // ISO date string
  priority: 'low' | 'medium' | 'high';
  isActive: boolean;
  createdAt: string;
  adminType?: 'tip' | 'update' | 'promotion'; // Set on notifications written in the admin panel, rather than app-wide announcements
}

export interface ViewedAnnouncement {
  announcementId: string;
  viewedAt: string;
}

export interface ScannedReceiptData {
  date?: string;
  cost?: number;
  serviceType?: string;
  description?: string;  // NOW: Detailed list of items/services
  vendor?: string;        // NEW: Shop/vendor name
  mileage?: number;
}

export interface MileageLog {
  id: string;
  vehicleId: string;
  userId: string;
  date: string;           // ISO date
  odometer: number;       // km reading
  notes?: string;
  // Fuel tracking (optional per entry)
  fuelAmount?: number;    // liters
  fuelCost?: number;      // total fuel cost (RM)
  fuelPricePerLiter?: number;
  isFuelStop: boolean;    // whether this entry includes a fuel fill-up
  createdAt: string;
}

export interface MileageStats {
  totalDistance: number;
  avgDailyKm: number;
  avgMonthlyKm: number;
  // Fuel stats
  totalFuelCost: number;
  totalFuelLiters: number;
  avgFuelEfficiency: number;  // km/L
  avgFuelCostPerKm: number;
  fuelLogCount: number;
}