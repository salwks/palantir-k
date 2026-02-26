from typing import Any, Dict, Optional

from pydantic import BaseModel


class Shelter(BaseModel):
    shelterId: str
    name: str
    address: Optional[str] = None
    capacity: int = 0
    currentOccupancy: int = 0
    status: str = "AVAILABLE"
    type: Optional[str] = None
    location: Optional[Dict[str, Any]] = None
    areaM2: Optional[float] = None
    isUnderground: Optional[bool] = None
    lastSyncedAt: Optional[str] = None


class Hospital(BaseModel):
    hospitalId: str
    name: str
    address: Optional[str] = None
    availableBeds: int = 0
    totalBeds: int = 0
    hasEmergencyRoom: bool = False
    status: str = "OPERATIONAL"
    location: Optional[Dict[str, Any]] = None
    phone: Optional[str] = None
    erClassification: Optional[str] = None
    hasAmbulance: Optional[bool] = None
    hpid: Optional[str] = None
    lastSyncedAt: Optional[str] = None


class FireStation(BaseModel):
    stationId: str
    name: str
    address: Optional[str] = None
    personnelCount: int = 0
    availablePersonnel: int = 0
    hasRescueBoat: bool = False
    location: Optional[Dict[str, Any]] = None


class Ambulance(BaseModel):
    ambulanceId: str
    callSign: str
    status: str = "AVAILABLE"
    hasALS: bool = False
    currentLocation: Optional[Dict[str, Any]] = None


class CCTVCamera(BaseModel):
    cameraId: str
    name: str
    status: str = "ONLINE"
    streamUrl: Optional[str] = None
    type: Optional[str] = None
    resolution: Optional[str] = None
    hasNightVision: bool = False
    location: Optional[Dict[str, Any]] = None


class ResourceOverview(BaseModel):
    total_shelters: int = 0
    active_shelters: int = 0
    total_hospitals: int = 0
    available_beds: int = 0
    total_fire_stations: int = 0
    total_ambulances: int = 0
    available_ambulances: int = 0
    total_cameras: int = 0
    online_cameras: int = 0
