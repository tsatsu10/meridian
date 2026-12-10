import type { Client } from "../../database/schema";
import { toClientDto, type ClientDto } from "../lib/client-dto";

/**
 * The row has already been loaded and authorized by loadAuthorizedClient;
 * this exists so every controller returns the same DTO shape.
 */
function getClient(client: Client): ClientDto {
  return toClientDto(client);
}

export default getClient;
