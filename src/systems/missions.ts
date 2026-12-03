import * as THREE from 'three';
import { distXZ } from '../core/math';
import { getGroundHeight } from '../world/cityData';
import { INTERIORS, INTERIOR_ORIGIN_Y, interiorLocalToWorld, type InteriorId } from '../world/interiors';

export type MissionCategory =
  | 'RACE'
  | 'COURIER'
  | 'EXPLORE'
  | 'VALET'
  | 'HEIST'
  | 'CONTRACT'
  | 'PURSUIT'
  | 'SMUGGLER';

export interface MissionStep {
  label: string;
  /** World-space outdoor waypoint (for interior steps, this is the venue's sidewalk entrance). */
  x: number;
  z: number;
  radius: number;
  requireOnFoot?: boolean;
  requireInCar?: boolean;
  requireVehicleId?: string;
  /** If set, player must be inside this enterable venue at local (interiorX, interiorZ). */
  requireInteriorId?: InteriorId;
  interiorX?: number;
  interiorZ?: number;
  interiorRadius?: number;
  /** If true, player must press [E] within radius instead of auto-triggering on proximity. */
  requireInteract?: boolean;
  interactPrompt?: string;
  /** Minimum speed in MPH required when passing this waypoint. */
  minSpeedMph?: number;
  /** Raises or clears City Heat when this step completes. */
  triggerHeatLevel?: 0 | 1 | 2 | 3;
  /** If true, player must have zero City Heat (evade pursuit or hit a Respray Bay) to complete this step. */
  requireZeroHeat?: boolean;
  /** Story/radio dialogue toast shown when this step is completed. */
  dialogue?: string;
}

export interface MissionUpdateContext {
  activeInteriorId?: InteriorId | null;
  interactPressed?: boolean;
  speedMph?: number;
  heatLevel?: number;
}

export interface MissionDef {
  id: string;
  title: string;
  district: string;
  category: MissionCategory;
  description: string;
  startX: number;
  startZ: number;
  startRadius: number;
  timeLimitSec: number; // 0 = untimed
  rewardCash: number;
  steps: MissionStep[];
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'ocean-drive-sprint',
    title: 'Ocean Drive Sprint',
    district: 'Ocean Drive',
    category: 'RACE',
    description: 'Tear north up Ocean Drive, cross the Causeway to Key Sol, and race back.',
    startX: 140,
    startZ: 10,
    startRadius: 11,
    timeLimitSec: 110,
    rewardCash: 2500,
    steps: [
      { label: 'Blast North up Ocean Drive', x: 140, z: -110, radius: 13, requireInCar: true },
      { label: 'Hit the Key Sol Causeway entrance', x: 140, z: -200, radius: 13, requireInCar: true },
      { label: 'Cross the Causeway arch onto Key Sol', x: 262, z: -200, radius: 13, requireInCar: true },
      { label: 'Sweep around Key Sol North Point', x: 338, z: -255, radius: 14, requireInCar: true },
      { label: 'Drift the South Villa bend', x: 338, z: -145, radius: 14, requireInCar: true },
      { label: 'Sprint back to the Ocean Drive finish', x: 140, z: 70, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'south-pier-drop',
    title: 'South Pier Drop',
    district: 'South Pier',
    category: 'COURIER',
    description: 'Park at South Pier, run out on foot to the lighthouse, and deliver the case Downtown.',
    startX: 140,
    startZ: 130,
    startRadius: 11,
    timeLimitSec: 120,
    rewardCash: 3200,
    steps: [
      { label: 'Drive to the South Pier entrance', x: 154, z: 160, radius: 12, requireInCar: true },
      { label: 'Exit car [E] and run on foot to the Lighthouse Pavilion', x: 268, z: 160, radius: 10, requireOnFoot: true },
      { label: 'Hop back in a car and deliver the case to Downtown Biscayne', x: -200, z: -110, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'neon-midnight-run',
    title: 'Neon Strip Run',
    district: 'Neon Strip',
    category: 'COURIER',
    description: 'Hit four electric Midtown club drops before the clock runs dry.',
    startX: -20,
    startZ: -20,
    startRadius: 11,
    timeLimitSec: 90,
    rewardCash: 3000,
    steps: [
      { label: 'Drop at Club Solaris (North Neon Ave)', x: -20, z: -110, radius: 13, requireInCar: true },
      { label: 'Swing west to Brickell Velvet Lounge', x: -110, z: -20, radius: 13, requireInCar: true },
      { label: 'Cut south to Midtown Arcade', x: -20, z: 70, radius: 13, requireInCar: true },
      { label: 'Finish at Collins Terrace', x: 70, z: -20, radius: 14, requireInCar: true },
    ],
  },
  {
    id: 'boardwalk-stroll',
    title: 'Boardwalk Scoop',
    district: 'Palm Plaza',
    category: 'EXPLORE',
    description: 'Explore Sol Coast on foot from Palm Plaza down to the golden beach lifeguard towers.',
    startX: 40,
    startZ: 25,
    startRadius: 9,
    timeLimitSec: 0,
    rewardCash: 1800,
    steps: [
      { label: 'Walk east to the Boardwalk Promenade', x: 159, z: 10, radius: 9, requireOnFoot: true },
      { label: 'Check the Central Lifeguard Tower on the sand', x: 190, z: 10, radius: 9, requireOnFoot: true },
      { label: 'Stroll south along the surf to the South Lifeguard Tower', x: 190, z: 105, radius: 9, requireOnFoot: true },
      { label: 'Return up the boardwalk steps', x: 159, z: 70, radius: 10, requireOnFoot: true },
    ],
  },
  {
    id: 'marina-valet-express',
    title: 'Marina Valet Express',
    district: 'Marina Cove',
    category: 'VALET',
    description: 'Take the parked Key Sol Spyder from Marina Cove and deliver it to Collins Hotel Row.',
    startX: 10,
    startZ: 176,
    startRadius: 10,
    timeLimitSec: 95,
    rewardCash: 3500,
    steps: [
      {
        label: 'Enter the white Key Sol Spyder parked at Marina Cove',
        x: 18,
        z: 164,
        radius: 14,
        requireVehicleId: 'keysol-spyder',
      },
      {
        label: 'Cruise west along the Marina Boulevard',
        x: -110,
        z: 160,
        radius: 15,
        requireVehicleId: 'keysol-spyder',
      },
      {
        label: 'Deliver the Key Sol Spyder to Collins Hotel Row',
        x: 70,
        z: -110,
        radius: 15,
        requireVehicleId: 'keysol-spyder',
      },
    ],
  },
  {
    id: 'sol-coast-grand-tour',
    title: 'Sol Coast Grand Tour',
    district: 'Downtown Biscayne',
    category: 'RACE',
    description: 'A full-city coastal circuit linking Downtown, Marina Cove, Ocean Drive, and Key Sol.',
    startX: -110,
    startZ: -110,
    startRadius: 12,
    timeLimitSec: 150,
    rewardCash: 4500,
    steps: [
      { label: 'Head south through Biscayne to the Harbor Corner', x: -200, z: 160, radius: 15, requireInCar: true },
      { label: 'Race east along the Marina waterfront to South Pier', x: 140, z: 160, radius: 15, requireInCar: true },
      { label: 'Full throttle north up Ocean Drive to the Causeway', x: 140, z: -200, radius: 15, requireInCar: true },
      { label: 'Loop out to Key Sol East Overlook', x: 338, z: -200, radius: 16, requireInCar: true },
      { label: 'Return across the bridge to Palm Plaza North', x: 25, z: -20, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'wynwood-mural-dash',
    title: 'Wynwood Mural Dash',
    district: 'Wynwood Arts',
    category: 'COURIER',
    description: 'Weave through the Wynwood gallery blocks and deliver fresh prints to Sol Coast Arena.',
    startX: -110,
    startZ: -290,
    startRadius: 12,
    timeLimitSec: 105,
    rewardCash: 3400,
    steps: [
      { label: 'Pick up prints at Wynwood Central Gallery', x: -200, z: -290, radius: 14, requireInCar: true },
      { label: 'Cut north past the mural alleys', x: -290, z: -380, radius: 14, requireInCar: true },
      { label: 'Deliver to Sol Coast Arena Plaza', x: -290, z: -200, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'coral-heights-cruise',
    title: 'Coral Heights Tour',
    district: 'Coral Heights',
    category: 'EXPLORE',
    description: 'Cruise the Mediterranean boulevards of Coral Heights and shoot hoops at Coral Park.',
    startX: -290,
    startZ: 70,
    startRadius: 11,
    timeLimitSec: 0,
    rewardCash: 2200,
    steps: [
      { label: 'Drive west down Coral Boulevard', x: -380, z: 70, radius: 14, requireInCar: true },
      { label: 'Pull up to Coral Park Courts and step out [E]', x: -335, z: 25, radius: 12, requireOnFoot: true },
      { label: 'Head south to the West Marina Overlook', x: -380, z: 160, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'north-beach-grand-prix',
    title: 'North Bay Grand Prix',
    district: 'North Beach',
    category: 'RACE',
    description: 'Flat-out resort boulevard sprint across North Beach, Wynwood, and back down Ocean Drive.',
    startX: 70,
    startZ: -290,
    startRadius: 12,
    timeLimitSec: 125,
    rewardCash: 4200,
    steps: [
      { label: 'Fly north to North Bay Overlook', x: 140, z: -380, radius: 15, requireInCar: true },
      { label: 'Sweep west across North Boulevard', x: -110, z: -380, radius: 15, requireInCar: true },
      { label: 'Dive south through Midtown', x: -20, z: -200, radius: 15, requireInCar: true },
      { label: 'Finish at the North Beach Resort Strip', x: 140, z: -290, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'vault-job-biscayne',
    title: 'The Biscayne Vault Job',
    district: 'Bayview Heights',
    category: 'HEIST',
    description: 'Meet Valeria at Bayview Sky Lounge, grab thermal gear at Port Sol, crack Biscayne Reserve Vault, shake Heat, and stash the score on Key Sol.',
    startX: -20,
    startZ: -605,
    startRadius: 12,
    timeLimitSec: 0,
    rewardCash: 12000,
    steps: [
      {
        label: 'Enter Bayview Sky Lounge & meet Valeria in the VIP Backroom [E]',
        x: -35.5,
        z: -605.0,
        radius: 6,
        requireInteriorId: 'bayview-penthouse',
        interiorX: -14.0,
        interiorZ: -4.2,
        interiorRadius: 4.5,
        requireInteract: true,
        interactPrompt: 'Talk to Valeria — Collect Vault Override Codes',
        dialogue: 'Valeria: "Override codes are live. Grab the thermal kit down at Port Sol Cargo Yard next."',
      },
      {
        label: 'Drive to Port Sol Cargo Yard & grab the thermal vault kit [E]',
        x: -470,
        z: 258,
        radius: 12,
        requireInteract: true,
        interactPrompt: 'Secure Vault Thermal Kit',
        dialogue: 'Valeria (Radio): "Kit secured. Head straight to Biscayne Reserve Bank in Downtown."',
      },
      {
        label: 'Enter Biscayne Reserve Bank & crack the Steel Vault in the back [E]',
        x: -125.5,
        z: -65.0,
        radius: 6,
        requireInteriorId: 'biscayne-vault',
        interiorX: 0,
        interiorZ: -14.5,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Crack Biscayne Reserve Steel Vault',
        triggerHeatLevel: 3,
        dialogue: 'ALARM TRIPPED! Vault cleared — get outside, hit Sol Coast Customs Bay to clear Heat Level 3!',
      },
      {
        label: 'Escape patrol & respray at Sol Coast Customs Bay (Zero Heat required)',
        x: -560,
        z: -155,
        radius: 14,
        requireInCar: true,
        requireZeroHeat: true,
        dialogue: 'Rico (Radio): "Fresh coat, clean plates! Take the bonds across the Causeway to Key Sol Villa."',
      },
      {
        label: 'Enter Key Sol Villa Safehouse & stash the score on the Ops Table [E]',
        x: 273.5,
        z: -222.0,
        radius: 6,
        requireInteriorId: 'keysol-safehouse',
        interiorX: 0,
        interiorZ: -5.5,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Stash Biscayne Vault Score on Ops Table',
        triggerHeatLevel: 0,
        dialogue: 'Valeria (Radio): "Flawless score. Your $12,000 cut is wired — Sol Coast is yours."',
      },
    ],
  },
  {
    id: 'midnight-boost',
    title: 'Midnight Syndicate Boost',
    district: 'Everglade Edge',
    category: 'CONTRACT',
    description: 'Take Rico’s tuning contract inside Sol Coast Customs, trip the Ocean Drive radar at 105+ MPH, and deliver clean to Starlight Key.',
    startX: -560,
    startZ: -155,
    startRadius: 12,
    timeLimitSec: 210,
    rewardCash: 6500,
    steps: [
      {
        label: 'Step inside Sol Coast Customs & talk to Rico in the garage bay [E]',
        x: -575.5,
        z: -155.0,
        radius: 6,
        requireInteriorId: 'sol-customs',
        interiorX: -1.8,
        interiorZ: -5.2,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Accept Boost Contract from Rico',
        dialogue: 'Rico: "Buyer on Starlight Key wants proof of speed. Hit 105+ MPH past Ocean Drive radar!"',
      },
      {
        label: 'Blast past the Ocean Drive Radar at 105+ MPH',
        x: 140,
        z: -60,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 105,
        triggerHeatLevel: 2,
        dialogue: 'RADAR FLASH! Patrol alerted (Heat 2) — floor it north to North Bay Causeway!',
      },
      {
        label: 'Tear east across the North Bay Causeway onto Starlight Key',
        x: 200,
        z: -380,
        radius: 16,
        requireInCar: true,
        dialogue: 'Rico (Radio): "Lose the patrol or hit a Respray Bay, then drop the car on Starlight East Loop!"',
      },
      {
        label: 'Deliver clean (Zero Heat) to Starlight Key East Overlook',
        x: 390,
        z: -384,
        radius: 15,
        requireInCar: true,
        requireZeroHeat: true,
      },
    ],
  },
  {
    id: 'harbor-run',
    title: 'Port Sol Manifest',
    district: 'Marina Cove',
    category: 'SMUGGLER',
    description: 'Meet Captain Vega inside Marina Cove Yacht Club, grab the cargo manifest at Port Sol, and deliver it to Café Habana.',
    startX: -20,
    startZ: 115,
    startRadius: 12,
    timeLimitSec: 200,
    rewardCash: 5800,
    steps: [
      {
        label: 'Enter Marina Cove Yacht Club & meet Captain Vega [E]',
        x: -35.5,
        z: 115.0,
        radius: 6,
        requireInteriorId: 'marina-charter',
        interiorX: -5.2,
        interiorZ: 1.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Get Port Sol Manifest Orders from Captain Vega',
        dialogue: 'Captain Vega: "Container manifest is waiting on the west quay at Port Sol. Move quick!"',
      },
      {
        label: 'Drive to Port Sol West Quay & pick up the manifest case [E]',
        x: -560,
        z: 258,
        radius: 13,
        requireInteract: true,
        interactPrompt: 'Grab Port Sol Shipping Manifest',
        triggerHeatLevel: 1,
        dialogue: 'Port security spotted you! Swing north through Everglade Edge to shake the patrol.',
      },
      {
        label: 'Cut north along Everglade Way',
        x: -650,
        z: -20,
        radius: 16,
        requireInCar: true,
      },
      {
        label: 'Enter Café Habana & hand off the manifest to Sofia [E]',
        x: -275.4,
        z: 8.4,
        radius: 6,
        requireInteriorId: 'cafe-habana',
        interiorX: -3.9,
        interiorZ: 3.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Deliver Shipping Manifest to Sofia',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'neon-dj-escort',
    title: 'After-Hours Dubplate',
    district: 'Ocean Drive',
    category: 'CONTRACT',
    description: 'Pick up a VIP pass at Hotel Solaire, collect DJ Echo’s rare vinyl inside Sunset Arcade, and deliver it to Club Neon’s DJ booth.',
    startX: 140,
    startZ: -62,
    startRadius: 12,
    timeLimitSec: 0,
    rewardCash: 5200,
    steps: [
      {
        label: 'Enter Hotel Solaire & collect the VIP Pass from Elena at the desk [E]',
        x: 126.5,
        z: -62.0,
        radius: 6,
        requireInteriorId: 'hotel-solaire',
        interiorX: 0,
        interiorZ: 3.5,
        interiorRadius: 5.0,
        requireInteract: true,
        interactPrompt: 'Collect VIP Club Pass from Elena',
        dialogue: 'Elena: "DJ Echo is holding the vinyl dubplate in the back lounge of Sunset Arcade."',
      },
      {
        label: 'Enter Sunset Arcade & collect the Master Vinyl from DJ Echo [E]',
        x: -4.5,
        z: -245.0,
        radius: 6,
        requireInteriorId: 'neon-arcade',
        interiorX: 15.2,
        interiorZ: -6.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Collect Master Synthwave Dubplate',
        dialogue: 'DJ Echo: "Handle that wax like gold — rush it straight down Neon Blvd to Club Neon!"',
      },
      {
        label: 'Drive south down Neon Blvd to Club Neon',
        x: -20,
        z: -48,
        radius: 15,
        requireInCar: true,
      },
      {
        label: 'Step inside Club Neon & drop the vinyl at the main DJ Booth [E]',
        x: -4.3,
        z: -48.4,
        radius: 6,
        requireInteriorId: 'club-neon',
        interiorX: 0,
        interiorZ: -18.0,
        interiorRadius: 5.2,
        requireInteract: true,
        interactPrompt: 'Deliver Master Vinyl to the DJ Booth',
      },
    ],
  },
  {
    id: 'starlight-circuit',
    title: 'Twin-Causeway Midnight Cup',
    district: 'Starlight Key',
    category: 'RACE',
    description: 'High-speed offshore island circuit linking North Bay Causeway, Starlight Key, Island Link Bridge, and Key Sol.',
    startX: 140,
    startZ: -290,
    startRadius: 12,
    timeLimitSec: 135,
    rewardCash: 6000,
    steps: [
      { label: 'Launch east across North Bay Causeway', x: 200, z: -380, radius: 15, requireInCar: true },
      { label: 'Sweep Starlight Key North Hairpin', x: 390, z: -440, radius: 16, requireInCar: true },
      { label: 'Cross the Island Link Bridge south onto Key Sol', x: 338, z: -292, radius: 15, requireInCar: true },
      { label: 'Drift around Key Sol South Villa Corner', x: 338, z: -145, radius: 16, requireInCar: true },
      { label: 'Full throttle west across Key Sol Causeway', x: 200, z: -200, radius: 15, requireInCar: true },
      { label: 'Finish north on Ocean Drive', x: 140, z: -290, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'sunset-ridge-escape',
    title: 'Highland Getaway',
    district: 'Bayview Heights',
    category: 'PURSUIT',
    description: 'Snatch an encrypted drive on Northline Pkwy under immediate Heat Level 3, rocket down Palmetto Expwy at 110+ MPH, and vanish at Port Sol.',
    startX: -200,
    startZ: -650,
    startRadius: 12,
    timeLimitSec: 210,
    rewardCash: 7500,
    steps: [
      {
        label: 'Grab the encrypted drive on Northline Pkwy [E]',
        x: -380,
        z: -740,
        radius: 14,
        requireInteract: true,
        interactPrompt: 'Grab Encrypted Drive (Triggers Heat Level 3)',
        triggerHeatLevel: 3,
        dialogue: 'PATROL ALERT! Heat Level 3 active — dive downhill along Sunset Ridge Dr!',
      },
      { label: 'Blast downhill through Sunset Hills', x: -560, z: -470, radius: 16, requireInCar: true },
      {
        label: 'Hit 110+ MPH southbound on Palmetto Expressway',
        x: -740,
        z: -200,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 110,
        dialogue: 'Clear of the highway cameras! Hit a Respray Bay or lose the patrol, then reach Port Sol.',
      },
      {
        label: 'Reach Port Sol East Dock with Zero Heat',
        x: -380,
        z: 258,
        radius: 16,
        requireInCar: true,
        requireZeroHeat: true,
      },
    ],
  },
  {
    id: 'art-heist-recovery',
    title: 'The Stolen Canvas',
    district: 'Wynwood Arts',
    category: 'HEIST',
    description: 'Brief with André inside Wynwood Gallery, recover a stolen canvas from Starlight Key Helipad under Heat, and return it to the gallery.',
    startX: -200,
    startZ: -228,
    startRadius: 12,
    timeLimitSec: 0,
    rewardCash: 8500,
    steps: [
      {
        label: 'Enter Wynwood Art Gallery & talk to Curator André [E]',
        x: -186.1,
        z: -228.4,
        radius: 6,
        requireInteriorId: 'wynwood-gallery',
        interiorX: 7.0,
        interiorZ: 7.2,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Inspect Missing Artwork with André',
        dialogue: 'André: "The tracker pinged at Starlight Key’s central helipad. Recover it before their chopper lands!"',
      },
      {
        label: 'Drive to Starlight Key Helipad & recover the canvas [E]',
        x: 326,
        z: -384,
        radius: 12,
        requireInteract: true,
        interactPrompt: 'Recover Stolen Sol Coast Canvas',
        triggerHeatLevel: 2,
        dialogue: 'Canvas recovered! Patrol alerted (Heat 2) — race west across North Bay Causeway!',
      },
      {
        label: 'Cross back onto the mainland at North Bay Causeway',
        x: 140,
        z: -380,
        radius: 16,
        requireInCar: true,
      },
      {
        label: 'Return the recovered canvas to André inside Wynwood Gallery [E]',
        x: -186.1,
        z: -228.4,
        radius: 6,
        requireInteriorId: 'wynwood-gallery',
        interiorX: 7.0,
        interiorZ: 7.2,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Return Recovered Canvas to André',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'coastal-apex-stunt',
    title: 'Sol Coast Stunt Showcase',
    district: 'Everglade Edge',
    category: 'RACE',
    description: 'Chain four urban stunt jump ramps across Everglade Plaza, Port Sol, Marina Blvd, and Ocean Drive at high speed.',
    startX: -650,
    startZ: -245,
    startRadius: 12,
    timeLimitSec: 165,
    rewardCash: 5500,
    steps: [
      { label: 'Launch the Everglade Stunt Plaza ramp at 60+ MPH', x: -695, z: -245, radius: 14, requireInCar: true, minSpeedMph: 60 },
      { label: 'Hit the Port Sol Container Leap at 60+ MPH', x: -470, z: 258, radius: 14, requireInCar: true, minSpeedMph: 60 },
      { label: 'Send it off the Marina Boulevard Kick at 60+ MPH', x: -200, z: 160, radius: 14, requireInCar: true, minSpeedMph: 60 },
      { label: 'Finish big on the Ocean Drive Launch ramp at 65+ MPH', x: 140, z: 96, radius: 15, requireInCar: true, minSpeedMph: 65 },
    ],
  },
  {
    id: 'emerald-casino-score',
    title: 'Emerald Royale High-Stakes',
    district: 'Starlight Key',
    category: 'HEIST',
    description: 'Plan the score with Producer Nova, pull patrol shift logs from Metro Precinct, hit Emerald Royale Casino Cage, blast down Sol Airfield at 125+ MPH, and stash the haul on Key Sol.',
    startX: 262,
    startZ: -405,
    startRadius: 12,
    timeLimitSec: 0,
    rewardCash: 15000,
    steps: [
      {
        label: 'Enter Starlight Sound Studio & brief with Producer Nova [E]',
        x: 273.5,
        z: -405.0,
        radius: 6,
        requireInteriorId: 'starlight-studio',
        interiorX: 0,
        interiorZ: -3.4,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Brief with Producer Nova on Emerald Royale',
        dialogue: 'Nova: "Emerald Cay’s Reserve Cage moves $15K in chips tonight. Grab patrol schedules from Metro Precinct first."',
      },
      {
        label: 'Enter Sol Coast Metro Precinct & copy dispatch shift logs [E]',
        x: -215.5,
        z: -155.0,
        radius: 6,
        requireInteriorId: 'sol-precinct',
        interiorX: 0,
        interiorZ: -9.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Copy Patrol Shift Logs from Dispatch',
        dialogue: 'Nova (Radio): "Shift window is open! Cross Emerald Causeway and hit The Emerald Royale Cashier Cage."',
      },
      {
        label: 'Enter The Emerald Royale Casino & crack the Cashier Cage [E]',
        x: 483.5,
        z: -200.0,
        radius: 6,
        requireInteriorId: 'emerald-casino',
        interiorX: 16.8,
        interiorZ: -11.6,
        interiorRadius: 5.0,
        requireInteract: true,
        interactPrompt: 'Crack Emerald Royale Cashier Cage',
        triggerHeatLevel: 3,
        dialogue: 'CASINO ALARM! Heat Level 3 — rocket west across the city and hit 125+ MPH on Sol Airfield Runway!',
      },
      {
        label: 'Hit 125+ MPH down Sol Coast Airfield Executive Runway',
        x: -860,
        z: -410,
        radius: 18,
        requireInCar: true,
        minSpeedMph: 125,
        dialogue: 'Pilot Ace (Radio): "Pull into our Hangar Respray Bay to shake the heat, then head to Key Sol!"',
      },
      {
        label: 'Clear Heat at Sol Airfield Hangar Bay (Zero Heat required)',
        x: -828,
        z: -290,
        radius: 15,
        requireInCar: true,
        requireZeroHeat: true,
      },
      {
        label: 'Stash the Emerald Royale haul at Key Sol Villa Safehouse [E]',
        x: 273.5,
        z: -222.0,
        radius: 6,
        requireInteriorId: 'keysol-safehouse',
        interiorX: 0,
        interiorZ: -5.5,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Stash Emerald Royale Score',
        triggerHeatLevel: 0,
        dialogue: 'Nova (Radio): "Legendary island score — $15,000 wired to your account!"',
      },
    ],
  },
  {
    id: 'runway-extraction',
    title: 'Runway Midnight Extraction',
    district: 'Sol Coast Airfield',
    category: 'SMUGGLER',
    description: 'Brief with Pilot Ace inside Sol Airfield Hangar, hit 130+ MPH on the runway, grab cargo at Port Sol, and deliver to Marina Cove Yacht Club.',
    startX: -860,
    startZ: -380,
    startRadius: 13,
    timeLimitSec: 220,
    rewardCash: 9000,
    steps: [
      {
        label: 'Enter Sol Airfield Private Hangar & meet Pilot Ace [E]',
        x: -814.5,
        z: -380.0,
        radius: 6,
        requireInteriorId: 'port-hangar',
        interiorX: -2.6,
        interiorZ: -5.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Accept Extraction Flight Orders from Pilot Ace',
        dialogue: 'Pilot Ace: "Warm up the engine down the north runway at 130+ MPH, then grab the crate at Port Sol."',
      },
      {
        label: 'Blast north down the Executive Runway at 130+ MPH',
        x: -860,
        z: -470,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 130,
      },
      {
        label: 'Grab the charter cargo case at Port Sol [E]',
        x: -470,
        z: 258,
        radius: 13,
        requireInteract: true,
        interactPrompt: 'Secure Charter Cargo Crate',
        triggerHeatLevel: 2,
        dialogue: 'Harbor patrol alerted (Heat 2)! Race east to Marina Cove Yacht Club!',
      },
      {
        label: 'Deliver the cargo to Captain Vega inside Marina Yacht Club [E]',
        x: -35.5,
        z: 115.0,
        radius: 6,
        requireInteriorId: 'marina-charter',
        interiorX: -5.2,
        interiorZ: 1.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Deliver Charter Cargo to Captain Vega',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'precinct-evidence-run',
    title: 'Civic Evidence Recovery',
    district: 'Biscayne Civic & Medical',
    category: 'PURSUIT',
    description: 'Take Detective Morales’s lead at Metro Precinct, recover missing evidence in Bayview Park under Heat, and secure it at Biscayne Medical.',
    startX: -200,
    startZ: -155,
    startRadius: 12,
    timeLimitSec: 200,
    rewardCash: 8000,
    steps: [
      {
        label: 'Enter Sol Coast Metro Precinct & talk to Detective Morales [E]',
        x: -215.5,
        z: -155.0,
        radius: 6,
        requireInteriorId: 'sol-precinct',
        interiorX: -2.0,
        interiorZ: -5.4,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Get Recovery Lead from Detective Morales',
        dialogue: 'Morales: "The missing lab case was stashed at Bayview Observatory Park. Grab it fast!"',
      },
      {
        label: 'Recover the evidence briefcase at Bayview Observatory Park [E]',
        x: -155,
        z: -695,
        radius: 12,
        requireInteract: true,
        interactPrompt: 'Recover Missing Lab Evidence Case',
        triggerHeatLevel: 2,
        dialogue: 'Rival interceptors flagged the beacon (Heat 2)! Race south to Biscayne Coastal Medical!',
      },
      {
        label: 'Deliver the case to Dr. Lin inside Biscayne Medical Center [E]',
        x: -215.5,
        z: -65.0,
        radius: 6,
        requireInteriorId: 'biscayne-med',
        interiorX: 0,
        interiorZ: -6.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Hand Evidence Case to Dr. Lin',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'triple-island-cup',
    title: 'Three-Island Ocean Marathon',
    district: 'Emerald Cay',
    category: 'RACE',
    description: 'High-speed ocean highway marathon linking Key Sol, Emerald Cay, Starlight Key, and all three neon causeway bridges.',
    startX: 140,
    startZ: -155,
    startRadius: 12,
    timeLimitSec: 160,
    rewardCash: 9500,
    steps: [
      { label: 'Cross Key Sol Causeway eastbound', x: 200, z: -200, radius: 16, requireInCar: true },
      { label: 'Fly east across Emerald Causeway onto Emerald Cay', x: 403, z: -200, radius: 16, requireInCar: true },
      { label: 'Sweep Emerald Cay East Casino Straight', x: 596, z: -200, radius: 16, requireInCar: true },
      { label: 'Cut north over the Island Link Bridge to Starlight Key', x: 338, z: -292, radius: 16, requireInCar: true },
      { label: 'Apex Starlight Key North Point', x: 390, z: -440, radius: 16, requireInCar: true },
      { label: 'Sprint west over North Bay Causeway to Ocean Drive finish', x: 140, z: -380, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'surf-iron-triathlon',
    title: 'Sol Beach Iron Challenge',
    district: 'Ocean Drive',
    category: 'EXPLORE',
    description: 'Check in with Coach Darius at Sol Beach Iron & Surf Club, then sprint the boardwalk, golden dunes, and South Pier on foot.',
    startX: 140,
    startZ: 115,
    startRadius: 11,
    timeLimitSec: 0,
    rewardCash: 4800,
    steps: [
      {
        label: 'Enter Sol Beach Iron & Surf Club & check in with Coach Darius [E]',
        x: 124.5,
        z: 115.0,
        radius: 6,
        requireInteriorId: 'ocean-gym',
        interiorX: -2.4,
        interiorZ: -7.4,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Start Iron Challenge with Coach Darius',
        dialogue: 'Coach Darius: "Clock is rolling! Sprint north on the boardwalk, hit the dunes, and finish at South Pier!"',
      },
      { label: 'Sprint north to the Boardwalk Espresso Stand on foot', x: 158, z: -25, radius: 10, requireOnFoot: true },
      { label: 'Cut east onto the North Sol Beach Dunes on foot', x: 186, z: -82, radius: 10, requireOnFoot: true },
      { label: 'Finish on foot at South Pier Lighthouse Pavilion', x: 268, z: 160, radius: 11, requireOnFoot: true },
    ],
  },
  {
    id: 'platinum-master-tape',
    title: 'Starlight Platinum Master',
    district: 'Emerald Cay',
    category: 'CONTRACT',
    description: 'Collect Producer Nova’s unreleased master reel from Starlight Sound Studio, rocket across North Bay Causeway, and drop it at Club Neon.',
    startX: 472,
    startZ: -200,
    startRadius: 12,
    timeLimitSec: 190,
    rewardCash: 7200,
    steps: [
      {
        label: 'Enter Starlight Sound Studio & collect the Platinum Master Reel [E]',
        x: 273.5,
        z: -405.0,
        radius: 6,
        requireInteriorId: 'starlight-studio',
        interiorX: 0,
        interiorZ: -3.4,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Collect Platinum Master Reel from Nova',
        dialogue: 'Nova: "That master reel debuts at Club Neon in 3 minutes — hit 105+ MPH across North Bay Causeway!"',
      },
      {
        label: 'Blast west across North Bay Causeway at 105+ MPH',
        x: 200,
        z: -380,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 105,
      },
      {
        label: 'Enter Club Neon & drop the Platinum Master at the DJ Booth [E]',
        x: -4.3,
        z: -48.4,
        radius: 6,
        requireInteriorId: 'club-neon',
        interiorX: 0,
        interiorZ: -18.0,
        interiorRadius: 5.2,
        requireInteract: true,
        interactPrompt: 'Deliver Platinum Master Reel to DJ Booth',
      },
    ],
  },
];

export interface ActiveMissionState {
  def: MissionDef;
  stepIndex: number;
  elapsedSec: number;
  remainingSec: number;
}

export interface MissionUpdateEvent {
  type: 'step' | 'complete' | 'fail' | 'hint';
  message: string;
  rewardCash?: number;
  missionId?: string;
  completionSec?: number;
  setHeatLevel?: 0 | 1 | 2 | 3;
}

export class MissionManager {
  public active: ActiveMissionState | null = null;
  public completedIds = new Set<string>();
  public bestTimes: Record<string, number> = Object.create(null);
  public trackedMissionId: string | null = null;

  public setBestTime(id: string, sec: number): void {
    if (
      typeof sec !== 'number' ||
      !Number.isFinite(sec) ||
      sec <= 0 ||
      !MISSIONS.some((m) => m.id === id)
    ) {
      return;
    }
    this.bestTimes[id] = Number(sec.toFixed(1));
  }

  public startMission(id: string): MissionDef | null {
    const def = MISSIONS.find((m) => m.id === id);
    if (!def) return null;
    this.active = {
      def,
      stepIndex: 0,
      elapsedSec: 0,
      remainingSec: def.timeLimitSec,
    };
    this.trackedMissionId = null;
    return def;
  }

  public cancelMission(): MissionDef | null {
    if (!this.active) return null;
    const def = this.active.def;
    this.active = null;
    return def;
  }

  public findNearbyStartBeacon(x: number, z: number): MissionDef | null {
    if (this.active) return null;
    for (const m of MISSIONS) {
      if (distXZ(x, z, m.startX, m.startZ) <= m.startRadius) {
        return m;
      }
    }
    return null;
  }

  public trackNearestMission(x: number, z: number): MissionDef | null {
    const uncompleted = MISSIONS.filter((m) => !this.completedIds.has(m.id));
    const pool = uncompleted.length > 0 ? uncompleted : MISSIONS;
    let best: MissionDef | null = null;
    let bestDist = Infinity;
    for (const m of pool) {
      const d = distXZ(x, z, m.startX, m.startZ);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    this.trackedMissionId = best ? best.id : null;
    return best;
  }

  public getCurrentTarget(activeInteriorId?: InteriorId | null): {
    x: number;
    z: number;
    label: string;
    isActiveObjective: boolean;
    isIndoorTarget?: boolean;
  } | null {
    if (this.active) {
      const step = this.active.def.steps[this.active.stepIndex];
      if (
        step.requireInteriorId &&
        activeInteriorId === step.requireInteriorId &&
        step.interiorX !== undefined &&
        step.interiorZ !== undefined
      ) {
        return {
          x: step.interiorX,
          z: step.interiorZ,
          label: step.label,
          isActiveObjective: true,
          isIndoorTarget: true,
        };
      }
      return { x: step.x, z: step.z, label: step.label, isActiveObjective: true };
    }
    if (this.trackedMissionId) {
      const m = MISSIONS.find((d) => d.id === this.trackedMissionId);
      if (m) {
        return { x: m.startX, z: m.startZ, label: `Mission: ${m.title}`, isActiveObjective: false };
      }
    }
    return null;
  }

  public getInteractPrompt(
    playerX: number,
    playerZ: number,
    vehicleId: string | null,
    activeInteriorId: InteriorId | null = null,
    heatLevel = 0,
  ): string | null {
    if (!this.active) return null;
    const step = this.active.def.steps[this.active.stepIndex];
    if (!step.requireInteract) return null;
    if (step.requireInteriorId) {
      if (activeInteriorId !== step.requireInteriorId) return null;
      const ix = step.interiorX ?? 0;
      const iz = step.interiorZ ?? 0;
      const ir = step.interiorRadius ?? 4.2;
      if (distXZ(playerX, playerZ, ix, iz) <= ir) {
        return step.interactPrompt ?? step.label;
      }
      return null;
    }
    if (activeInteriorId) return null;
    if (step.requireOnFoot && vehicleId !== null) return null;
    if (step.requireInCar && vehicleId === null) return null;
    if (step.requireZeroHeat && heatLevel > 0) return 'Lose City Heat first (hit a Respray Bay or evade patrol)';
    if (distXZ(playerX, playerZ, step.x, step.z) <= step.radius) {
      return step.interactPrompt ?? step.label;
    }
    return null;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    vehicleId: string | null,
    ctx?: MissionUpdateContext,
  ): MissionUpdateEvent | null {
    if (!this.active) return null;

    this.active.elapsedSec += dt;
    if (this.active.def.timeLimitSec > 0) {
      this.active.remainingSec -= dt;
      if (this.active.remainingSec <= 0) {
        const failedTitle = this.active.def.title;
        this.active = null;
        return {
          type: 'fail',
          setHeatLevel: 0,
          message: `${failedTitle} — Time expired! Head back to retry anytime.`,
        };
      }
    }

    const step = this.active.def.steps[this.active.stepIndex];
    const activeInteriorId = ctx?.activeInteriorId ?? null;

    let inRange = false;
    if (step.requireInteriorId) {
      if (activeInteriorId !== step.requireInteriorId) return null;
      const ix = step.interiorX ?? 0;
      const iz = step.interiorZ ?? 0;
      const ir = step.interiorRadius ?? 4.2;
      inRange = distXZ(playerX, playerZ, ix, iz) <= ir;
    } else {
      if (activeInteriorId !== null) return null;
      inRange = distXZ(playerX, playerZ, step.x, step.z) <= step.radius;
    }

    if (inRange) {
      if (step.requireOnFoot && vehicleId !== null) {
        return null;
      }
      if (step.requireInCar && vehicleId === null) {
        return null;
      }
      if (step.requireVehicleId && vehicleId !== step.requireVehicleId) {
        return null;
      }
      if (step.requireInteract && !ctx?.interactPressed) {
        return null;
      }
      if (step.minSpeedMph !== undefined && (ctx?.speedMph ?? 0) < step.minSpeedMph) {
        return null;
      }
      if (step.requireZeroHeat && (ctx?.heatLevel ?? 0) > 0) {
        return null;
      }

      this.active.stepIndex += 1;
      if (this.active.stepIndex >= this.active.def.steps.length) {
        const def = this.active.def;
        const sec = Number(this.active.elapsedSec.toFixed(1));
        this.completedIds.add(def.id);
        if (this.bestTimes[def.id] === undefined || sec < this.bestTimes[def.id]) {
          this.bestTimes[def.id] = sec;
        }
        this.active = null;
        return {
          type: 'complete',
          missionId: def.id,
          rewardCash: def.rewardCash,
          completionSec: sec,
          setHeatLevel: step.triggerHeatLevel ?? 0,
          message: step.dialogue
            ? `${step.dialogue} — Mission Complete: ${def.title} (+$${def.rewardCash.toLocaleString()})`
            : `Mission Complete: ${def.title} (+$${def.rewardCash.toLocaleString()})`,
        };
      }

      const nextStep = this.active.def.steps[this.active.stepIndex];
      return {
        type: 'step',
        setHeatLevel: step.triggerHeatLevel,
        message: step.dialogue ?? `Checkpoint reached! Next: ${nextStep.label}`,
      };
    }

    return null;
  }
}

export interface MissionBeaconRenderer {
  root: THREE.Group;
  update: (elapsed: number, manager: MissionManager, activeInteriorId?: InteriorId | null) => void;
}

export function createMissionBeacons(scene: THREE.Scene): MissionBeaconRenderer {
  const root = new THREE.Group();

  const makeBeacon = (colorHex: number, radius: number, height: number): THREE.Group => {
    const g = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius * 0.72, height, 18, 1, true), beamMat);
    beam.position.y = height * 0.5;
    g.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius * 0.95, 28), ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.2;
    g.add(ring);

    const gemMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), gemMat);
    gem.position.y = 3.2;
    g.add(gem);

    return g;
  };

  // Start beacons for all missions (Cyan = new, Mint = completed)
  const startBeacons = MISSIONS.map((m) => {
    const b = makeBeacon(0x2cf3ff, 3.6, 36);
    b.position.set(m.startX, getGroundHeight(m.startX, m.startZ), m.startZ);
    root.add(b);
    return { mission: m, group: b };
  });

  // Active objective gold checkpoint beacon + compact indoor objective gem
  const activeBeacon = makeBeacon(0xffcf5c, 5.2, 62);
  activeBeacon.visible = false;
  root.add(activeBeacon);

  const indoorBeacon = makeBeacon(0xffcf5c, 1.4, 3.2);
  indoorBeacon.visible = false;
  root.add(indoorBeacon);

  scene.add(root);

  return {
    root,
    update(elapsed: number, manager: MissionManager, activeInteriorId: InteriorId | null = null) {
      const pulse = 1 + Math.sin(elapsed * 3.5) * 0.1;
      for (const item of startBeacons) {
        item.group.visible = manager.active === null && activeInteriorId === null;
        if (item.group.visible) {
          const isDone = manager.completedIds.has(item.mission.id);
          const color = isDone ? 0x46f7b4 : 0x2cf3ff;
          item.group.children.forEach((child) => {
            const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
            mat.color.setHex(color);
            if ('emissive' in mat) mat.emissive.setHex(color);
          });
          const gem = item.group.children[2];
          gem.rotation.y = elapsed * 2.1;
          gem.position.y = 3.2 + Math.sin(elapsed * 2.8) * 0.45;
          item.group.children[1].scale.set(pulse, pulse, 1);
        }
      }

      if (manager.active) {
        const step = manager.active.def.steps[manager.active.stepIndex];
        if (
          step.requireInteriorId &&
          activeInteriorId === step.requireInteriorId &&
          step.interiorX !== undefined &&
          step.interiorZ !== undefined
        ) {
          const venue = INTERIORS.find((v) => v.id === step.requireInteriorId);
          activeBeacon.visible = false;
          if (venue) {
            const wp = interiorLocalToWorld(venue, step.interiorX, INTERIOR_ORIGIN_Y, step.interiorZ, 0);
            indoorBeacon.visible = true;
            indoorBeacon.position.set(wp.x, wp.y, wp.z);
            const gem = indoorBeacon.children[2];
            gem.rotation.y = elapsed * 3.4;
            gem.position.y = 1.6 + Math.sin(elapsed * 4.0) * 0.22;
            indoorBeacon.children[1].scale.set(pulse, pulse, 1);
          } else {
            indoorBeacon.visible = false;
          }
        } else {
          indoorBeacon.visible = false;
          activeBeacon.visible = activeInteriorId === null;
          if (activeBeacon.visible) {
            activeBeacon.position.set(step.x, getGroundHeight(step.x, step.z), step.z);
            const gem = activeBeacon.children[2];
            gem.rotation.y = elapsed * 3.0;
            gem.position.y = 4.0 + Math.sin(elapsed * 3.6) * 0.55;
            activeBeacon.children[1].scale.set(pulse, pulse, 1);
          }
        }
      } else {
        activeBeacon.visible = false;
        indoorBeacon.visible = false;
      }
    },
  };
}
