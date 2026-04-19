import logging
from typing import Dict, Optional
from dataclasses import dataclass
from collections import defaultdict

logger = logging.getLogger(__name__)

@dataclass
class ParticipantInfo:
    identity: str
    name: str
    join_time_ms: int

class SpeakerMapper:
    """
    Maps STT speaker IDs to actual LiveKit participant identities.
    
    Strategy:
    1. Track when participants join
    2. When a speaker is detected, match to most recent joiner
    3. Build confidence over time based on speaking patterns
    """
    
    def __init__(self):
        self.participants: Dict[str, ParticipantInfo] = {}
        self.speaker_to_participant: Dict[str, str] = {}
        self.participant_last_spoke: Dict[str, int] = {}
        self.speaker_segments: Dict[str, int] = defaultdict(int)
        
    def add_participant(self, identity: str, name: str, join_time_ms: int):
        """Register a participant joining the room"""
        self.participants[identity] = ParticipantInfo(
            identity=identity,
            name=name,
            join_time_ms=join_time_ms
        )
        logger.info(f"Participant joined: {name} ({identity})")
    
    def remove_participant(self, identity: str):
        """Remove a participant who left"""
        if identity in self.participants:
            del self.participants[identity]
            logger.info(f"Participant left: {identity}")
    
    def map_speaker(
        self,
        speaker_id: str,
        timestamp_ms: int,
        participant_identity: Optional[str] = None,
        participant_name: Optional[str] = None,
    ) -> tuple[Optional[str], Optional[str]]:
        """
        Map a speaker ID to a participant identity and name.
        
        Returns: (participant_identity, participant_name)
        """
        if participant_identity:
            if participant_identity not in self.participants:
                inferred_name = (participant_name or participant_identity).strip() or participant_identity
                self.participants[participant_identity] = ParticipantInfo(
                    identity=participant_identity,
                    name=inferred_name,
                    join_time_ms=max(timestamp_ms, 0),
                )
            self.speaker_to_participant[speaker_id] = participant_identity
            self.participant_last_spoke[participant_identity] = timestamp_ms
            participant = self.participants[participant_identity]
            return participant.identity, participant.name
        
        if speaker_id in self.speaker_to_participant:
            identity = self.speaker_to_participant[speaker_id]
            if identity in self.participants:
                participant = self.participants[identity]
                self.participant_last_spoke[identity] = timestamp_ms
                return participant.identity, participant.name
        
        unmapped_participants = [
            p for p in self.participants.values()
            if p.identity not in self.speaker_to_participant.values()
        ]
        
        if unmapped_participants:
            candidate = max(
                [p for p in unmapped_participants if p.join_time_ms <= timestamp_ms],
                key=lambda p: p.join_time_ms,
                default=None
            )
            
            if candidate:
                self.speaker_to_participant[speaker_id] = candidate.identity
                self.participant_last_spoke[candidate.identity] = timestamp_ms
                logger.info(f"Mapped {speaker_id} -> {candidate.name} ({candidate.identity})")
                return candidate.identity, candidate.name
        
        logger.warning(f"Could not map {speaker_id} to participant")
        return None, f"Speaker {speaker_id}"
    
    def get_mapping(self, speaker_id: str) -> Optional[tuple[str, str]]:
        """Get existing mapping for a speaker"""
        if speaker_id in self.speaker_to_participant:
            identity = self.speaker_to_participant[speaker_id]
            if identity in self.participants:
                participant = self.participants[identity]
                return participant.identity, participant.name
        return None, None
