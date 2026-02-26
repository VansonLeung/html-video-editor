import cv2
import numpy as np
from pathlib import Path
from typing import List, Dict, Tuple
import logging
from io import BytesIO
from PIL import Image
import base64

logger = logging.getLogger(__name__)


class HybridFrameExtractor:
    """
    Hybrid frame extraction combining:
    1. Scene change detection
    2. Motion detection
    3. Evenly distributed fallback
    """
    
    def __init__(self, scene_threshold: float = 30.0, motion_threshold: float = 5.0):
        self.scene_threshold = scene_threshold
        self.motion_threshold = motion_threshold
    
    def extract_frames(
        self, 
        video_path: Path, 
        num_frames: int = 10, 
        max_frames: int = 30,
        method: str = "hybrid"
    ) -> List[Dict]:
        """
        Extract frames using specified method
        
        Args:
            video_path: Path to video file
            num_frames: Target number of frames
            max_frames: Maximum frames to extract
            method: "hybrid", "scene", "motion", or "even"
        
        Returns:
            List of dicts with frame_number, timestamp, and base64 image
        """
        if method == "hybrid":
            return self._extract_hybrid(video_path, num_frames, max_frames)
        elif method == "scene":
            return self._extract_scene_changes(video_path, num_frames, max_frames)
        elif method == "motion":
            return self._extract_motion_frames(video_path, num_frames, max_frames)
        else:  # "even"
            return self._extract_evenly(video_path, num_frames, max_frames)
    
    def _extract_hybrid(
        self, 
        video_path: Path, 
        num_frames: int, 
        max_frames: int
    ) -> List[Dict]:
        """Hybrid approach: scene changes + motion + evenly distributed"""
        try:
            cap = cv2.VideoCapture(str(video_path))
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            fps = cap.get(cv2.CAP_PROP_FPS)
            
            logger.info(f"Hybrid extraction: {total_frames} frames, {fps:.2f} fps")
            
            # Step 1: Detect scene changes
            scene_frames = self._detect_scene_changes(cap, total_frames)
            logger.info(f"Detected {len(scene_frames)} scene changes")
            
            # Step 2: Detect high-motion frames
            motion_frames = self._detect_motion_frames(cap, total_frames)
            logger.info(f"Detected {len(motion_frames)} high-motion frames")
            
            # Step 3: Combine and deduplicate
            key_frames = set(scene_frames + motion_frames)
            
            # Step 4: Add evenly distributed frames if needed
            if len(key_frames) < num_frames:
                step = total_frames // num_frames
                even_frames = list(range(0, total_frames, step))[:num_frames]
                key_frames.update(even_frames)
                logger.info(f"Added {len(even_frames)} evenly distributed frames")
            
            # Step 5: Sort and limit
            selected_frames = sorted(list(key_frames))[:max_frames]
            logger.info(f"Selected {len(selected_frames)} frames total")
            
            # Step 6: Extract and encode frames
            frames_data = self._encode_frames(cap, selected_frames, fps)
            
            cap.release()
            return frames_data
            
        except Exception as e:
            logger.error(f"Error in hybrid extraction: {e}")
            # Fallback to evenly distributed
            return self._extract_evenly(video_path, num_frames, max_frames)
    
    def _detect_scene_changes(self, cap: cv2.VideoCapture, total_frames: int) -> List[int]:
        """Detect frames where scene changes significantly"""
        scene_frames = [0]  # Always include first frame
        prev_frame = None
        
        # Sample every Nth frame for efficiency
        sample_rate = max(1, total_frames // 100)
        
        for i in range(0, total_frames, sample_rate):
            cap.set(cv2.CAP_PROP_POS_FRAMES, i)
            ret, frame = cap.read()
            
            if not ret:
                continue
            
            # Convert to grayscale and resize for faster comparison
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            gray = cv2.resize(gray, (320, 180))
            
            if prev_frame is not None:
                # Calculate frame difference
                diff = cv2.absdiff(prev_frame, gray)
                mean_diff = np.mean(diff)
                
                if mean_diff > self.scene_threshold:
                    scene_frames.append(i)
            
            prev_frame = gray
        
        return scene_frames
    
    def _detect_motion_frames(self, cap: cv2.VideoCapture, total_frames: int) -> List[int]:
        """Detect frames with significant motion"""
        motion_frames = []
        prev_frame = None
        
        # Sample every Nth frame
        sample_rate = max(1, total_frames // 100)
        
        for i in range(0, total_frames, sample_rate):
            cap.set(cv2.CAP_PROP_POS_FRAMES, i)
            ret, frame = cap.read()
            
            if not ret:
                continue
            
            # Convert to grayscale and resize
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            gray = cv2.resize(gray, (320, 180))
            
            if prev_frame is not None:
                # Calculate motion using frame difference
                diff = cv2.absdiff(prev_frame, gray)
                motion_score = np.std(diff)  # Standard deviation indicates motion
                
                if motion_score > self.motion_threshold:
                    motion_frames.append(i)
            
            prev_frame = gray
        
        return motion_frames
    
    def _extract_evenly(
        self, 
        video_path: Path, 
        num_frames: int, 
        max_frames: int
    ) -> List[Dict]:
        """Simple evenly distributed extraction"""
        try:
            cap = cv2.VideoCapture(str(video_path))
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            fps = cap.get(cv2.CAP_PROP_FPS)
            
            if total_frames == 0:
                raise ValueError("Video has no frames")
            
            # Calculate frame indices
            if total_frames <= max_frames:
                step = max(1, total_frames // num_frames)
                frame_indices = list(range(0, total_frames, step))
            else:
                step = total_frames // min(num_frames, max_frames)
                frame_indices = list(range(0, total_frames, step))[:max_frames]
            
            frames_data = self._encode_frames(cap, frame_indices, fps)
            
            cap.release()
            return frames_data
            
        except Exception as e:
            logger.error(f"Error in evenly distributed extraction: {e}")
            raise
    
    def _extract_scene_changes(
        self, 
        video_path: Path, 
        num_frames: int, 
        max_frames: int
    ) -> List[Dict]:
        """Extract frames at scene changes only"""
        try:
            cap = cv2.VideoCapture(str(video_path))
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            fps = cap.get(cv2.CAP_PROP_FPS)
            
            scene_frames = self._detect_scene_changes(cap, total_frames)
            
            # Limit to max_frames
            selected_frames = sorted(scene_frames)[:max_frames]
            
            # Add evenly distributed if too few
            if len(selected_frames) < num_frames:
                step = total_frames // num_frames
                even_frames = list(range(0, total_frames, step))[:num_frames]
                selected_frames = sorted(set(selected_frames + even_frames))[:max_frames]
            
            frames_data = self._encode_frames(cap, selected_frames, fps)
            
            cap.release()
            return frames_data
            
        except Exception as e:
            logger.error(f"Error in scene change extraction: {e}")
            return self._extract_evenly(video_path, num_frames, max_frames)
    
    def _extract_motion_frames(
        self, 
        video_path: Path, 
        num_frames: int, 
        max_frames: int
    ) -> List[Dict]:
        """Extract frames with highest motion"""
        try:
            cap = cv2.VideoCapture(str(video_path))
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            fps = cap.get(cv2.CAP_PROP_FPS)
            
            motion_frames = self._detect_motion_frames(cap, total_frames)
            
            # Limit to max_frames
            selected_frames = sorted(motion_frames)[:max_frames]
            
            # Add evenly distributed if too few
            if len(selected_frames) < num_frames:
                step = total_frames // num_frames
                even_frames = list(range(0, total_frames, step))[:num_frames]
                selected_frames = sorted(set(selected_frames + even_frames))[:max_frames]
            
            frames_data = self._encode_frames(cap, selected_frames, fps)
            
            cap.release()
            return frames_data
            
        except Exception as e:
            logger.error(f"Error in motion extraction: {e}")
            return self._extract_evenly(video_path, num_frames, max_frames)
    
    def _encode_frames(
        self, 
        cap: cv2.VideoCapture, 
        frame_indices: List[int], 
        fps: float
    ) -> List[Dict]:
        """Extract and encode frames to base64"""
        frames_data = []
        
        for idx in frame_indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ret, frame = cap.read()
            
            if ret:
                # Convert to RGB
                frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                pil_image = Image.fromarray(frame_rgb)
                
                # Resize if too large
                max_size = 1024
                if max(pil_image.size) > max_size:
                    pil_image.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
                
                # Convert to base64
                buffer = BytesIO()
                pil_image.save(buffer, format='JPEG', quality=85)
                img_base64 = base64.b64encode(buffer.getvalue()).decode('utf-8')
                
                timestamp = idx / fps if fps > 0 else 0
                frames_data.append({
                    'frame_number': idx,
                    'timestamp': timestamp,
                    'image': img_base64
                })
        
        return frames_data
