import { requestClient } from '#/api/request';

export interface Work {
  id: string;
  title: string;
  thumb: string;
  model: string;
  unassigned: boolean;
  loras: string[];
  artists: string[];
  tags: string[];
}

export interface Gallery {
  works: Work[];
  models: number;
  loras: number;
  artists: number;
  updated: string;
  pending: number;
}

export const getGallery = () => requestClient.get<Gallery>('/gallery');
