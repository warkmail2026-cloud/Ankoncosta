import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export interface DiscoveredPlaceItem {
  id: string;
  name: string;
  address: string;
  location: google.maps.LatLngLiteral;
  category: string;
  rating?: number | null;
  userRatingCount?: number | null;
  isOpenNow?: boolean | null;
  googleMapsUri?: string | null;
  websiteUri?: string | null;
  phoneNumber?: string | null;
}

export interface RouteStepSummary {
  index: number;
  instructions: string;
  maneuver?: string | null;
  distanceText: string;
  durationText: string;
}

export interface ComputedRouteSummary {
  distanceMeters: number;
  durationMillis: number;
  distanceLabel: string;
  durationLabel: string;
  travelMode: google.maps.TravelModeString;
  steps: RouteStepSummary[];
}

export function isGmpQuotaError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  const upper = msg.toUpperCase();
  return (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('OVERQUOTAMAPERROR') ||
    upper.includes('QUOTAEXCEEDEDERROR') ||
    upper.includes('QUOTA EXCEEDED') ||
    upper.includes('STATUS: 429') ||
    upper.includes('(429)')
  );
}

export function formatDistanceLabel(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters >= 10000 ? 1 : 2)} km`;
}

export function formatDurationLabel(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return '1 min';
  const totalMin = Math.max(1, Math.round(millis / 60000));
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

export function extractLatLngLiteral(
  loc: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): google.maps.LatLngLiteral | null {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
  const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return { lat, lng };
}

export function toDiscoveredPlaceItem(place: google.maps.places.Place): DiscoveredPlaceItem | null {
  const pt = extractLatLngLiteral(place.location);
  if (!pt) return null;
  let isOpenNow: boolean | null = null;
  const periods = place.regularOpeningHours?.periods;
  if (Array.isArray(periods) && periods.length > 0) {
    // Only mark open/closed safely if weekdayDescriptions/periods present; exact open status stays optional
    isOpenNow = null;
  }
  return {
    id: place.id || `${pt.lat.toFixed(5)}_${pt.lng.toFixed(5)}`,
    name: place.displayName || 'Selected Place',
    address: place.formattedAddress || `${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`,
    location: pt,
    category: place.primaryTypeDisplayName || 'Place',
    rating: typeof place.rating === 'number' ? place.rating : null,
    userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : null,
    isOpenNow,
    googleMapsUri: place.googleMapsURI || null,
    websiteUri: place.websiteURI || null,
    phoneNumber: place.nationalPhoneNumber || null,
  };
}

function serializeLatLngVal(
  pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): string {
  const lit = extractLatLngLiteral(pt);
  return lit ? `${lit.lat.toFixed(4)},${lit.lng.toFixed(4)}` : '';
}

function serializeAutocompleteOptions(
  opts: Partial<google.maps.places.AutocompleteRequest>
): string {
  let biasKey = '';
  const b = opts.locationBias;
  if (b && typeof b === 'object' && 'center' in b && b.center) {
    biasKey = `c:${serializeLatLngVal(b.center as google.maps.LatLngLiteral)}:${b.radius ?? 0}`;
  } else if (b && typeof b === 'object' && 'lat' in b) {
    biasKey = `p:${serializeLatLngVal(b as google.maps.LatLngLiteral)}`;
  }
  return [
    opts.language ?? '',
    opts.region ?? '',
    opts.includedPrimaryTypes?.join(',') ?? '',
    opts.includedRegionCodes?.join(',') ?? '',
    serializeLatLngVal(opts.origin),
    biasKey,
  ].join('|');
}

export function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestOptionsRef = useRef(requestOptions);

  useEffect(() => {
    requestOptionsRef.current = requestOptions;
  });

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();
  const optionsKey = serializeAutocompleteOptions(requestOptions);

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${optionsKey}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        ...requestOptionsRef.current,
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          if (isGmpQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setError(err instanceof Error ? err.message : 'Unable to load place suggestions.');
          console.error('Autocomplete request failed:', err);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, optionsKey, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return {
    placesLib,
    suggestions,
    isLoading,
    error,
    retry,
    resetSession,
  };
}

export const PLACE_FETCH_FIELDS: string[] = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'viewport',
  'primaryTypeDisplayName',
  'rating',
  'userRatingCount',
  'googleMapsURI',
  'websiteURI',
  'nationalPhoneNumber',
];

export function usePlaceDiscovery() {
  const placesLib = useMapsLibrary('places');
  const [places, setPlaces] = useState<DiscoveredPlaceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastKeyRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  const searchByText = useCallback(
    async (textQuery: string, biasCenter?: google.maps.LatLngLiteral | null, force = false) => {
      const q = textQuery.trim();
      if (!placesLib || !q) return [] as DiscoveredPlaceItem[];
      const key = `text:${q}:${biasCenter ? `${biasCenter.lat.toFixed(3)},${biasCenter.lng.toFixed(3)}` : 'any'}`;
      if (!force && lastKeyRef.current === key) return null;
      lastKeyRef.current = key;
      const seq = ++requestSeqRef.current;

      setLoading(true);
      setError(null);
      try {
        const res = await placesLib.Place.searchByText({
          textQuery: q,
          fields: PLACE_FETCH_FIELDS,
          maxResultCount: 12,
          ...(biasCenter ? { locationBias: { center: biasCenter, radius: 15000 } } : {}),
        });
        if (seq !== requestSeqRef.current) return null;
        const mapped = (res.places || [])
          .map(toDiscoveredPlaceItem)
          .filter((item): item is DiscoveredPlaceItem => Boolean(item));
        setPlaces(mapped);
        setLoading(false);
        return mapped;
      } catch (err) {
        if (seq !== requestSeqRef.current) return null;
        if (isGmpQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setError(err instanceof Error ? err.message : 'Unable to search places right now.');
        setLoading(false);
        return [];
      }
    },
    [placesLib]
  );

  const searchNearby = useCallback(
    async (
      primaryTypes: string[],
      center: google.maps.LatLngLiteral,
      radiusMeters = 4500,
      force = false
    ) => {
      if (!placesLib || primaryTypes.length === 0) return [] as DiscoveredPlaceItem[];
      const key = `nearby:${primaryTypes.join(',')}:${center.lat.toFixed(3)},${center.lng.toFixed(3)}:${radiusMeters}`;
      if (!force && lastKeyRef.current === key) return null;
      lastKeyRef.current = key;
      const seq = ++requestSeqRef.current;

      setLoading(true);
      setError(null);
      try {
        const res = await placesLib.Place.searchNearby({
          fields: PLACE_FETCH_FIELDS,
          includedPrimaryTypes: primaryTypes,
          locationRestriction: {
            center,
            radius: radiusMeters,
          },
          maxResultCount: 12,
        });
        if (seq !== requestSeqRef.current) return null;
        const mapped = (res.places || [])
          .map(toDiscoveredPlaceItem)
          .filter((item): item is DiscoveredPlaceItem => Boolean(item));
        setPlaces(mapped);
        setLoading(false);
        return mapped;
      } catch (err) {
        if (seq !== requestSeqRef.current) return null;
        if (isGmpQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setError(err instanceof Error ? err.message : 'Unable to find nearby places.');
        setLoading(false);
        return [];
      }
    },
    [placesLib]
  );

  const clearResults = useCallback(() => {
    lastKeyRef.current = null;
    setPlaces([]);
    setError(null);
  }, []);

  return {
    placesLib,
    places,
    setPlaces,
    loading,
    error,
    setError,
    searchByText,
    searchNearby,
    clearResults,
  };
}
