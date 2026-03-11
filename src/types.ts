export interface CarListing {
  id: string;
  title: string;
  url: string;
  year?: number;
  price?: number;
  mileage?: number;
  distanceMiles?: number;
  dealerName?: string;
  location?: string;
  imageUrl?: string;
}

export interface MonitorResult {
  checkedAt: string;
  totalListings: number;
  totalNewDetected: number;
  comparedAgainstDiscord: boolean;
  newListings: CarListing[];
  notifiedCount: number;
}
